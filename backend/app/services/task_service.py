"""Task business logic: CRUD, subtasks, scheduling (calendar event + time block) and completion sync.

The calendar `Event` model belongs to the calendar module (TASK-03). It is resolved lazily so this
module keeps working (scheduled_start/scheduled_end are still stored on the task) when it is absent.
"""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional, Sequence, Tuple

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.planner import DailyPriority, TimeBlock
from app.models.task import Subtask, Task, TaskReminder
from app.schemas.task import SubtaskCreate, SubtaskUpdate, TaskCreate, TaskScheduleIn, TaskUpdate

DEFAULT_DURATION_MIN = 60
PRIORITY_COLORS = {"low": "#10b981", "medium": "#6366f1", "high": "#f59e0b", "urgent": "#ef4444"}


class TaskError(Exception):
    """Domain error mapped to an HTTP status by the endpoint layer."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ------------------------------------------------------------------ calendar gateway
def _event_cls():
    try:
        from app.models.event import Event  # type: ignore

        return Event
    except Exception:  # calendar module not installed / not importable
        return None


def _event_columns(cls) -> set:
    return {c.key for c in cls.__table__.columns}


async def _create_event(db: AsyncSession, task: Task) -> Optional[uuid.UUID]:
    cls = _event_cls()
    if cls is None or not task.scheduled_start:
        return None
    cols = _event_columns(cls)
    values = {
        "user_id": task.user_id,
        "title": task.title,
        "description": task.description,
        "start_time": task.scheduled_start,
        "end_time": task.scheduled_end,
        "color": PRIORITY_COLORS.get(task.priority, "#6366f1"),
        "task_id": task.id,
    }
    event = cls(**{k: v for k, v in values.items() if k in cols})
    db.add(event)
    await db.flush()
    return event.id


async def _sync_event(db: AsyncSession, task: Task) -> None:
    """Push task state (title/time/completion) to its linked calendar event."""
    cls = _event_cls()
    if cls is None or not task.event_id:
        return
    event = await db.get(cls, task.event_id)
    if event is None:
        task.event_id = None
        return
    cols = _event_columns(cls)
    updates: dict = {"title": task.title, "start_time": task.scheduled_start, "end_time": task.scheduled_end}
    done = task.status == "done"
    if "status" in cols:
        updates["status"] = "completed" if done else "confirmed"
    if "is_completed" in cols:
        updates["is_completed"] = done
    if "color" in cols:
        updates["color"] = "#9ca3af" if done else PRIORITY_COLORS.get(task.priority, "#6366f1")
    for k, v in updates.items():
        if k in cols and v is not None:
            setattr(event, k, v)


async def _delete_event(db: AsyncSession, event_id: Optional[uuid.UUID]) -> None:
    cls = _event_cls()
    if cls is None or not event_id:
        return
    event = await db.get(cls, event_id)
    if event is not None:
        await db.delete(event)


# ------------------------------------------------------------------ queries
def _base(user_id: uuid.UUID):
    return select(Task).where(Task.user_id == user_id, Task.deleted_at.is_(None))


async def get_task(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID) -> Task:
    res = await db.execute(_base(user_id).where(Task.id == task_id))
    task = res.scalar_one_or_none()
    if task is None:
        raise TaskError("Task not found", 404)
    return task


async def list_tasks(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    project_id: Optional[uuid.UUID] = None,
    q: Optional[str] = None,
    scheduled: Optional[bool] = None,
    parent_task_id: Optional[uuid.UUID] = None,
    due_before: Optional[datetime] = None,
    due_after: Optional[datetime] = None,
    sort: str = "created_at",
    descending: bool = True,
    limit: int = 50,
    offset: int = 0,
) -> Tuple[Sequence[Task], int]:
    stmt = _base(user_id)
    if status:
        stmt = stmt.where(Task.status == status)
    if priority:
        stmt = stmt.where(Task.priority == priority)
    if project_id:
        stmt = stmt.where(Task.project_id == project_id)
    if parent_task_id:
        stmt = stmt.where(Task.parent_task_id == parent_task_id)
    if scheduled is True:
        stmt = stmt.where(Task.scheduled_start.is_not(None))
    elif scheduled is False:
        stmt = stmt.where(Task.scheduled_start.is_(None))
    if due_before:
        stmt = stmt.where(Task.due_date <= due_before)
    if due_after:
        stmt = stmt.where(Task.due_date >= due_after)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Task.title.ilike(like), Task.description.ilike(like)))

    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()

    if sort == "priority":
        rank = func.array_position(["urgent", "high", "medium", "low"], Task.priority)
        order = rank.desc() if descending else rank.asc()
    else:
        col = getattr(Task, sort, Task.created_at)
        order = col.desc().nulls_last() if descending else col.asc().nulls_last()
    stmt = stmt.order_by(order, Task.created_at.desc()).limit(limit).offset(offset)
    rows = (await db.execute(stmt)).scalars().all()
    return rows, total


async def list_inbox(db: AsyncSession, user_id: uuid.UUID, limit: int = 100, offset: int = 0):
    """Unscheduled, open, top-level tasks."""
    stmt = (
        _base(user_id)
        .where(
            Task.scheduled_start.is_(None),
            Task.status.in_(("todo", "in_progress")),
            Task.parent_task_id.is_(None),
        )
    )
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rank = func.array_position(["urgent", "high", "medium", "low"], Task.priority)
    stmt = stmt.order_by(rank.asc(), Task.due_date.asc().nulls_last(), Task.created_at.desc()).limit(limit).offset(offset)
    return (await db.execute(stmt)).scalars().all(), total


# ------------------------------------------------------------------ CRUD
async def _validate_parent(db: AsyncSession, user_id: uuid.UUID, parent_id: uuid.UUID, self_id: Optional[uuid.UUID] = None):
    if self_id and parent_id == self_id:
        raise TaskError("A task cannot be its own parent", 422)
    parent = await get_task(db, user_id, parent_id) if parent_id else None
    if parent is not None and parent.parent_task_id is not None:
        raise TaskError("Nested sub-tasks deeper than one level are not supported", 422)


async def create_task(db: AsyncSession, user_id: uuid.UUID, body: TaskCreate) -> Task:
    if body.parent_task_id:
        await _validate_parent(db, user_id, body.parent_task_id)
    task = Task(
        user_id=user_id,
        title=body.title,
        description=body.description,
        status=body.status,
        priority=body.priority,
        due_date=body.due_date,
        project_id=body.project_id,
        parent_task_id=body.parent_task_id,
        time_estimate=body.time_estimate,
        completed_at=_now() if body.status == "done" else None,
    )
    task.subtasks = [
        Subtask(
            title=s.title,
            is_completed=s.is_completed,
            completed_at=_now() if s.is_completed else None,
            sort_order=s.sort_order if s.sort_order is not None else i,
        )
        for i, s in enumerate(body.subtasks)
    ]
    task.reminders = [TaskReminder(remind_at=r.remind_at) for r in body.reminders]
    db.add(task)
    await db.flush()
    await db.refresh(task)
    return task


async def update_task(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID, body: TaskUpdate) -> Task:
    task = await get_task(db, user_id, task_id)
    data = body.model_dump(exclude_unset=True)
    reminders = data.pop("reminders", None)
    if "parent_task_id" in data and data["parent_task_id"]:
        await _validate_parent(db, user_id, data["parent_task_id"], task.id)
    for key in ("title", "status", "priority"):
        if key in data and data[key] is None:
            data.pop(key)
    new_status = data.pop("status", None)
    for key, value in data.items():
        setattr(task, key, value)
    if new_status and new_status != task.status:
        await _apply_status(db, task, new_status)
    if reminders is not None:
        task.reminders = [TaskReminder(remind_at=r["remind_at"]) for r in reminders]
    await _sync_event(db, task)
    await _sync_time_blocks(db, task)
    await db.flush()
    await db.refresh(task)
    return task


async def _apply_status(db: AsyncSession, task: Task, status: str) -> None:
    task.status = status
    if status == "done":
        task.completed_at = _now()
        for s in task.subtasks:
            if not s.is_completed:
                s.is_completed, s.completed_at = True, _now()
    else:
        task.completed_at = None
    await _sync_event(db, task)


async def _sync_time_blocks(db: AsyncSession, task: Task) -> None:
    """Keep linked time blocks aligned with the task schedule/title."""
    blocks = (await db.execute(select(TimeBlock).where(TimeBlock.task_id == task.id))).scalars().all()
    for b in blocks:
        b.title = task.title
        if task.scheduled_start and task.scheduled_end:
            b.start_time, b.end_time = task.scheduled_start, task.scheduled_end


async def delete_task(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID) -> None:
    task = await get_task(db, user_id, task_id)
    await _clear_schedule(db, task, delete_blocks=True)
    task.deleted_at = _now()
    # remove from daily priorities
    prios = (await db.execute(select(DailyPriority).where(DailyPriority.task_id == task.id))).scalars().all()
    for p in prios:
        await db.delete(p)
    await db.flush()


# ------------------------------------------------------------------ subtasks
async def add_subtask(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID, body: SubtaskCreate) -> Task:
    task = await get_task(db, user_id, task_id)
    order = body.sort_order if body.sort_order is not None else (max((s.sort_order for s in task.subtasks), default=-1) + 1)
    task.subtasks.append(
        Subtask(title=body.title, is_completed=body.is_completed, completed_at=_now() if body.is_completed else None, sort_order=order)
    )
    await db.flush()
    await db.refresh(task)
    return task


def _find_subtask(task: Task, subtask_id: uuid.UUID) -> Subtask:
    for s in task.subtasks:
        if s.id == subtask_id:
            return s
    raise TaskError("Subtask not found", 404)


async def update_subtask(
    db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID, subtask_id: uuid.UUID, body: SubtaskUpdate
) -> Task:
    task = await get_task(db, user_id, task_id)
    sub = _find_subtask(task, subtask_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("title") is not None:
        sub.title = data["title"].strip() or sub.title
    if data.get("sort_order") is not None:
        sub.sort_order = data["sort_order"]
    if data.get("is_completed") is not None and data["is_completed"] != sub.is_completed:
        sub.is_completed = data["is_completed"]
        sub.completed_at = _now() if sub.is_completed else None
    await db.flush()
    await db.refresh(task)
    return task


async def delete_subtask(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID, subtask_id: uuid.UUID) -> Task:
    task = await get_task(db, user_id, task_id)
    task.subtasks.remove(_find_subtask(task, subtask_id))
    await db.flush()
    await db.refresh(task)
    return task


# ------------------------------------------------------------------ scheduling
async def schedule_task(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID, body: TaskScheduleIn) -> Task:
    """Schedule a task: stores the slot, creates/updates the calendar event and a linked time block."""
    task = await get_task(db, user_id, task_id)
    if task.status in ("done", "cancelled"):
        raise TaskError(f"Cannot schedule a {task.status} task", 409)
    start = body.start_time
    if body.end_time is not None:
        end = body.end_time
    else:
        minutes = body.duration_minutes or task.time_estimate or DEFAULT_DURATION_MIN
        end = start + timedelta(minutes=minutes)
    task.scheduled_start, task.scheduled_end = start, end

    if task.event_id:
        await _sync_event(db, task)
    else:
        task.event_id = await _create_event(db, task)

    blocks = (await db.execute(select(TimeBlock).where(TimeBlock.task_id == task.id, TimeBlock.user_id == user_id))).scalars().all()
    if blocks:
        for b in blocks:
            b.start_time, b.end_time, b.event_id, b.title = start, end, task.event_id, task.title
    elif body.create_time_block:
        db.add(
            TimeBlock(
                user_id=user_id, task_id=task.id, title=task.title, start_time=start, end_time=end,
                color=PRIORITY_COLORS.get(task.priority, "#6366f1"), event_id=task.event_id,
            )
        )
    await db.flush()
    await db.refresh(task)
    return task


async def _clear_schedule(db: AsyncSession, task: Task, delete_blocks: bool) -> None:
    await _delete_event(db, task.event_id)
    task.event_id = None
    task.scheduled_start = None
    task.scheduled_end = None
    if delete_blocks:
        blocks = (await db.execute(select(TimeBlock).where(TimeBlock.task_id == task.id))).scalars().all()
        for b in blocks:
            await db.delete(b)


async def unschedule_task(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID) -> Task:
    task = await get_task(db, user_id, task_id)
    await _clear_schedule(db, task, delete_blocks=True)
    await db.flush()
    await db.refresh(task)
    return task


async def unschedule_after_block_removed(db: AsyncSession, user_id: uuid.UUID, task_id: uuid.UUID) -> None:
    """Called by the planner when the last time block of a task is deleted."""
    res = await db.execute(_base(user_id).where(Task.id == task_id))
    task = res.scalar_one_or_none()
    if task is None:
        return
    remaining = (await db.execute(select(func.count()).select_from(TimeBlock).where(TimeBlock.task_id == task_id))).scalar_one()
    if remaining == 0:
        await _clear_schedule(db, task, delete_blocks=False)
