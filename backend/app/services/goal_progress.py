"""Pure progress / milestone logic for personal goals (no DB access)."""
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Dict, Optional

from app.models.goal import GoalStatus


def _num(v: Any) -> Decimal:
    return Decimal(str(v if v is not None else 0))


def progress_percent(current: Any, target: Any) -> float:
    """Percentage 0..100 (clamped), rounded to 2 decimals."""
    t = _num(target)
    if t <= 0:
        return 0.0
    pct = _num(current) / t * 100
    return float(round(max(Decimal(0), min(Decimal(100), pct)), 2))


def milestone_stats(milestones) -> Dict[str, Any]:
    total = len(milestones)
    done = sum(1 for m in milestones if m.is_completed)
    pct = round(done / total * 100, 2) if total else 0.0
    return {"total": total, "completed": done, "percent": pct}


def overall_progress(goal) -> float:
    """Value-based progress; falls back to milestone progress when value untouched."""
    value_pct = progress_percent(goal.current_value, goal.target_value)
    if value_pct == 0.0 and goal.milestones:
        return milestone_stats(goal.milestones)["percent"]
    return value_pct


def days_remaining(goal, today: Optional[date] = None) -> Optional[int]:
    if not goal.deadline:
        return None
    return (goal.deadline - (today or date.today())).days


def is_overdue(goal, today: Optional[date] = None) -> bool:
    d = days_remaining(goal, today)
    return d is not None and d < 0 and goal.status == GoalStatus.active


def on_track(goal, today: Optional[date] = None) -> Optional[bool]:
    """Compare actual progress to linear expected progress between start and deadline."""
    if not goal.deadline or not goal.start_date:
        return None
    today = today or date.today()
    span = (goal.deadline - goal.start_date).days
    if span <= 0:
        return overall_progress(goal) >= 100
    elapsed = max(0, min(span, (today - goal.start_date).days))
    expected = elapsed / span * 100
    return overall_progress(goal) + 1e-9 >= expected


def sync_milestones_with_value(goal, now: Optional[datetime] = None) -> None:
    """Auto-complete value-targeted milestones that current_value has reached."""
    now = now or datetime.now(timezone.utc)
    cur = _num(goal.current_value)
    for m in goal.milestones:
        if m.target_value is not None and not m.is_completed and cur >= _num(m.target_value):
            m.is_completed = True
            m.completed_at = now


def apply_progress(goal, *, current_value=None, increment=None, now: Optional[datetime] = None) -> None:
    """Mutate goal with new progress; handle milestone sync and completion transitions."""
    now = now or datetime.now(timezone.utc)
    if current_value is not None:
        new = _num(current_value)
    else:
        new = _num(goal.current_value) + _num(increment)
    goal.current_value = max(Decimal(0), new)
    sync_milestones_with_value(goal, now)
    refresh_status(goal, now)


def refresh_status(goal, now: Optional[datetime] = None) -> None:
    now = now or datetime.now(timezone.utc)
    reached = _num(goal.current_value) >= _num(goal.target_value)
    if reached and goal.status == GoalStatus.active:
        goal.status = GoalStatus.completed
        goal.completed_at = now
    elif not reached and goal.status == GoalStatus.completed:
        goal.status = GoalStatus.active
        goal.completed_at = None


def set_milestone_completed(goal, milestone, completed: bool, now: Optional[datetime] = None) -> None:
    now = now or datetime.now(timezone.utc)
    milestone.is_completed = completed
    milestone.completed_at = now if completed else None
    if completed and milestone.target_value is not None and _num(goal.current_value) < _num(milestone.target_value):
        goal.current_value = _num(milestone.target_value)
        refresh_status(goal, now)
