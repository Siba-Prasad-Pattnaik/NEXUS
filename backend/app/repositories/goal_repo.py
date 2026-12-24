"""Data access for personal goals (async SQLAlchemy 2.0). All queries are user-scoped."""
import uuid
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Sequence, Tuple

from sqlalchemy import case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.goal import GoalCategory, GoalMilestone, GoalStatus, PersonalGoal

SORT_COLUMNS = {
    "created_at": PersonalGoal.created_at,
    "deadline": PersonalGoal.deadline,
    "title": PersonalGoal.title,
    "updated_at": PersonalGoal.updated_at,
}


def _progress_expr():
    """SQL expression: clamped progress percentage (0..100)."""
    return func.least(PersonalGoal.current_value / PersonalGoal.target_value, 1) * 100


async def get_goal(db: AsyncSession, user_id: uuid.UUID, goal_id: uuid.UUID) -> Optional[PersonalGoal]:
    stmt = (
        select(PersonalGoal)
        .where(PersonalGoal.id == goal_id, PersonalGoal.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_goals(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    status: Optional[GoalStatus] = None,
    category: Optional[GoalCategory] = None,
    q: Optional[str] = None,
    sort: str = "created_at",
    descending: bool = True,
    limit: int = 50,
    offset: int = 0,
) -> Tuple[Sequence[PersonalGoal], int]:
    conds = [PersonalGoal.user_id == user_id]
    if status:
        conds.append(PersonalGoal.status == status)
    if category:
        conds.append(PersonalGoal.category == category)
    if q:
        conds.append(PersonalGoal.title.ilike(f"%{q}%"))

    total = (await db.execute(select(func.count()).select_from(PersonalGoal).where(*conds))).scalar_one()
    col = SORT_COLUMNS.get(sort, PersonalGoal.created_at)
    order = col.desc().nulls_last() if descending else col.asc().nulls_last()
    stmt = select(PersonalGoal).where(*conds).order_by(order, PersonalGoal.id).limit(limit).offset(offset)
    rows = (await db.execute(stmt)).scalars().all()
    return rows, total


async def add_goal(db: AsyncSession, goal: PersonalGoal) -> PersonalGoal:
    db.add(goal)
    await db.flush()
    return await get_goal(db, goal.user_id, goal.id)  # type: ignore[return-value]


async def save(db: AsyncSession, goal: PersonalGoal) -> PersonalGoal:
    await db.flush()
    return await get_goal(db, goal.user_id, goal.id)  # type: ignore[return-value]


async def delete_goal(db: AsyncSession, goal: PersonalGoal) -> None:
    await db.execute(delete(PersonalGoal).where(PersonalGoal.id == goal.id, PersonalGoal.user_id == goal.user_id))
    db.expire_all()


async def dashboard_aggregates(db: AsyncSession, user_id: uuid.UUID, today: Optional[date] = None) -> Dict[str, Any]:
    """Single-pass aggregate queries (all hit the user_id composite indexes)."""
    today = today or date.today()
    soon = today + timedelta(days=7)
    active = PersonalGoal.status == GoalStatus.active

    counts_stmt = select(
        func.count().label("total"),
        func.count().filter(PersonalGoal.status == GoalStatus.active).label("active"),
        func.count().filter(PersonalGoal.status == GoalStatus.completed).label("completed"),
        func.count().filter(PersonalGoal.status == GoalStatus.paused).label("paused"),
        func.count().filter(PersonalGoal.status == GoalStatus.abandoned).label("abandoned"),
        func.count().filter(active, PersonalGoal.deadline < today).label("overdue"),
        func.count().filter(active, PersonalGoal.deadline >= today, PersonalGoal.deadline <= soon).label("due_soon"),
        func.coalesce(func.avg(_progress_expr()), 0).label("avg_progress"),
    ).where(PersonalGoal.user_id == user_id)
    counts = (await db.execute(counts_stmt)).one()

    cat_stmt = (
        select(PersonalGoal.category, func.count(), func.coalesce(func.avg(_progress_expr()), 0))
        .where(PersonalGoal.user_id == user_id)
        .group_by(PersonalGoal.category)
        .order_by(PersonalGoal.category)
    )
    by_category = [
        {"category": c, "count": n, "avg_progress_percent": round(float(a), 2)}
        for c, n, a in (await db.execute(cat_stmt)).all()
    ]

    ms_stmt = (
        select(GoalMilestone, PersonalGoal.title)
        .join(PersonalGoal, PersonalGoal.id == GoalMilestone.goal_id)
        .where(
            PersonalGoal.user_id == user_id,
            active,
            GoalMilestone.is_completed.is_(False),
            GoalMilestone.due_date.is_not(None),
        )
        .order_by(GoalMilestone.due_date.asc())
        .limit(10)
    )
    upcoming: List[Dict[str, Any]] = [
        {
            "id": str(m.id),
            "goal_id": str(m.goal_id),
            "goal_title": title,
            "title": m.title,
            "due_date": m.due_date.isoformat() if m.due_date else None,
            "overdue": bool(m.due_date and m.due_date < today),
        }
        for m, title in (await db.execute(ms_stmt)).all()
    ]

    top_stmt = (
        select(PersonalGoal)
        .where(PersonalGoal.user_id == user_id, active)
        .order_by(PersonalGoal.deadline.asc().nulls_last(), PersonalGoal.created_at.desc())
        .limit(5)
    )
    top = (await db.execute(top_stmt)).scalars().all()

    return {
        "counts": counts,
        "by_category": by_category,
        "upcoming_milestones": upcoming,
        "top_goals": top,
    }
