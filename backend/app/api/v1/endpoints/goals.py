"""Personal Goals API: /api/v1/goals

Mount with:  app.include_router(goals.router, prefix="/api/v1")
"""
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models.goal import GoalCategory, GoalMilestone, GoalStatus, PersonalGoal
from app.repositories import goal_repo
from app.schemas.goal import (
    CategoryBreakdown, Envelope, GoalCreate, GoalDashboard, GoalRead, GoalUpdate,
    MilestoneCreate, MilestoneRead, MilestoneUpdate, ProgressUpdate,
)
from app.services import goal_progress as gp

router = APIRouter(prefix="/goals", tags=["goals"])

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.api_v1_prefix}/auth/login")


async def current_user_id(token: str = Depends(oauth2_scheme)) -> uuid.UUID:
    """Resolve the authenticated user from the JWT access token (`sub` claim)."""
    exc = HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
        if payload.get("type", "access") != "access":
            raise exc
        return uuid.UUID(str(payload["sub"]))
    except (JWTError, KeyError, ValueError):
        raise exc


def _envelope(data: Any, **meta: Any) -> dict:
    return {
        "success": True,
        "data": data,
        "error": None,
        "meta": {"timestamp": datetime.now(timezone.utc).isoformat(), "version": "v1", **meta},
    }


def to_read(goal: PersonalGoal) -> GoalRead:
    """ORM -> response with computed progress fields."""
    out = GoalRead.model_validate(goal)
    stats = gp.milestone_stats(goal.milestones)
    out.progress_percent = gp.overall_progress(goal)
    out.milestones_total = stats["total"]
    out.milestones_completed = stats["completed"]
    out.milestone_progress_percent = stats["percent"]
    out.days_remaining = gp.days_remaining(goal)
    out.is_overdue = gp.is_overdue(goal)
    out.on_track = gp.on_track(goal)
    return out


async def _get_or_404(db: AsyncSession, user_id: uuid.UUID, goal_id: uuid.UUID) -> PersonalGoal:
    goal = await goal_repo.get_goal(db, user_id, goal_id)
    if not goal:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")
    return goal


def _find_milestone(goal: PersonalGoal, milestone_id: uuid.UUID) -> GoalMilestone:
    for m in goal.milestones:
        if m.id == milestone_id:
            return m
    raise HTTPException(status.HTTP_404_NOT_FOUND, "Milestone not found")


# ----------------------------------------------------------------- dashboard
@router.get("/dashboard", response_model=Envelope, summary="Goal dashboard aggregates")
async def dashboard(db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id)):
    agg = await goal_repo.dashboard_aggregates(db, user_id)
    c = agg["counts"]
    finished = c.completed + c.abandoned
    data = GoalDashboard(
        total=c.total, active=c.active, completed=c.completed, paused=c.paused, abandoned=c.abandoned,
        overdue=c.overdue, due_soon=c.due_soon,
        completion_rate=round(c.completed / c.total * 100, 2) if c.total else 0.0,
        avg_progress_percent=round(float(c.avg_progress), 2),
        by_category=[CategoryBreakdown(**b) for b in agg["by_category"]],
        upcoming_milestones=agg["upcoming_milestones"],
        top_goals=[to_read(g) for g in agg["top_goals"]],
    )
    return _envelope(data.model_dump(mode="json"))


# --------------------------------------------------------------------- CRUD
@router.get("", response_model=Envelope, summary="List goals")
async def list_goals(
    status_: Optional[GoalStatus] = Query(None, alias="status"),
    category: Optional[GoalCategory] = None,
    q: Optional[str] = Query(None, max_length=100),
    sort: str = Query("created_at", pattern="^(created_at|updated_at|deadline|title)$"),
    order: str = Query("desc", pattern="^(asc|desc)$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    user_id: uuid.UUID = Depends(current_user_id),
):
    rows, total = await goal_repo.list_goals(
        db, user_id, status=status_, category=category, q=q, sort=sort,
        descending=(order == "desc"), limit=limit, offset=offset,
    )
    items = [to_read(g).model_dump(mode="json") for g in rows]
    return _envelope(items, total=total, limit=limit, offset=offset)


@router.post("", response_model=Envelope, status_code=status.HTTP_201_CREATED, summary="Create goal")
async def create_goal(
    body: GoalCreate, db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id)
):
    goal = PersonalGoal(
        user_id=user_id, title=body.title, description=body.description, category=body.category,
        color=body.color, target_value=body.target_value, current_value=body.current_value,
        unit=body.unit, start_date=body.start_date, deadline=body.deadline, status=GoalStatus.active,
    )
    goal.milestones = [
        GoalMilestone(
            title=m.title, target_value=m.target_value, due_date=m.due_date,
            position=m.position if m.position is not None else i,
        )
        for i, m in enumerate(body.milestones)
    ]
    gp.sync_milestones_with_value(goal)
    gp.refresh_status(goal)
    goal = await goal_repo.add_goal(db, goal)
    return _envelope(to_read(goal).model_dump(mode="json"))


@router.get("/{goal_id}", response_model=Envelope, summary="Get goal")
async def get_goal(goal_id: uuid.UUID, db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id)):
    goal = await _get_or_404(db, user_id, goal_id)
    return _envelope(to_read(goal).model_dump(mode="json"))


@router.patch("/{goal_id}", response_model=Envelope, summary="Update goal")
async def update_goal(
    goal_id: uuid.UUID, body: GoalUpdate,
    db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id),
):
    goal = await _get_or_404(db, user_id, goal_id)
    data = body.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is None and key in ("title", "category", "status", "target_value"):
            continue
        setattr(goal, key, value)
    if goal.start_date and goal.deadline and goal.deadline < goal.start_date:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "deadline must be on or after start_date")

    if "status" in data and data["status"] is not None:
        if goal.status == GoalStatus.completed:
            goal.completed_at = goal.completed_at or datetime.now(timezone.utc)
        else:
            goal.completed_at = None
    elif "target_value" in data:
        gp.sync_milestones_with_value(goal)
        gp.refresh_status(goal)
    goal = await goal_repo.save(db, goal)
    return _envelope(to_read(goal).model_dump(mode="json"))


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete goal")
async def delete_goal(goal_id: uuid.UUID, db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id)):
    goal = await _get_or_404(db, user_id, goal_id)
    await goal_repo.delete_goal(db, goal)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- progress
@router.post("/{goal_id}/progress", response_model=Envelope, summary="Update goal progress")
async def update_progress(
    goal_id: uuid.UUID, body: ProgressUpdate,
    db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id),
):
    goal = await _get_or_404(db, user_id, goal_id)
    if goal.status in (GoalStatus.abandoned, GoalStatus.paused):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Cannot update progress of a {goal.status.value} goal")
    gp.apply_progress(goal, current_value=body.current_value, increment=body.increment)
    goal = await goal_repo.save(db, goal)
    return _envelope(to_read(goal).model_dump(mode="json"))


# --------------------------------------------------------------- milestones
@router.post("/{goal_id}/milestones", response_model=Envelope, status_code=status.HTTP_201_CREATED, summary="Add milestone")
async def add_milestone(
    goal_id: uuid.UUID, body: MilestoneCreate,
    db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id),
):
    goal = await _get_or_404(db, user_id, goal_id)
    position = body.position if body.position is not None else (max((m.position for m in goal.milestones), default=-1) + 1)
    goal.milestones.append(
        GoalMilestone(title=body.title, target_value=body.target_value, due_date=body.due_date, position=position)
    )
    gp.sync_milestones_with_value(goal)
    goal = await goal_repo.save(db, goal)
    return _envelope(to_read(goal).model_dump(mode="json"))


@router.patch("/{goal_id}/milestones/{milestone_id}", response_model=Envelope, summary="Update / complete milestone")
async def update_milestone(
    goal_id: uuid.UUID, milestone_id: uuid.UUID, body: MilestoneUpdate,
    db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id),
):
    goal = await _get_or_404(db, user_id, goal_id)
    m = _find_milestone(goal, milestone_id)
    data = body.model_dump(exclude_unset=True)
    completed = data.pop("is_completed", None)
    for key, value in data.items():
        if value is None and key in ("title", "position"):
            continue
        setattr(m, key, value)
    if completed is not None and completed != m.is_completed:
        gp.set_milestone_completed(goal, m, completed)
    goal = await goal_repo.save(db, goal)
    return _envelope(to_read(goal).model_dump(mode="json"))


@router.delete("/{goal_id}/milestones/{milestone_id}", response_model=Envelope, summary="Delete milestone")
async def delete_milestone(
    goal_id: uuid.UUID, milestone_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), user_id: uuid.UUID = Depends(current_user_id),
):
    goal = await _get_or_404(db, user_id, goal_id)
    m = _find_milestone(goal, milestone_id)
    goal.milestones.remove(m)
    goal = await goal_repo.save(db, goal)
    return _envelope(to_read(goal).model_dump(mode="json"))
