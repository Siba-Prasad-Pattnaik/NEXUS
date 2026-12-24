"""Unit tests for pure goal progress logic."""
import sys
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from app.models.goal import GoalStatus  # noqa: E402
from app.services import goal_progress as gp  # noqa: E402


def make_goal(**kw):
    base = dict(
        current_value=Decimal(0), target_value=Decimal(100), status=GoalStatus.active, completed_at=None,
        start_date=None, deadline=None, milestones=[],
    )
    base.update(kw)
    return NS(**base)


def ms(target=None, done=False):
    return NS(target_value=target, is_completed=done, completed_at=None)


def test_progress_percent_clamped():
    assert gp.progress_percent(50, 200) == 25.0
    assert gp.progress_percent(500, 100) == 100.0
    assert gp.progress_percent(1, 0) == 0.0


def test_milestone_stats():
    s = gp.milestone_stats([ms(done=True), ms(), ms(), ms(done=True)])
    assert s == {"total": 4, "completed": 2, "percent": 50.0}
    assert gp.milestone_stats([])["percent"] == 0.0


def test_overall_progress_falls_back_to_milestones():
    g = make_goal(milestones=[ms(done=True), ms()])
    assert gp.overall_progress(g) == 50.0
    g.current_value = Decimal(30)
    assert gp.overall_progress(g) == 30.0


def test_apply_progress_completes_goal_and_milestones():
    g = make_goal(milestones=[ms(Decimal(25)), ms(Decimal(75)), ms()])
    gp.apply_progress(g, increment=Decimal(30))
    assert [m.is_completed for m in g.milestones] == [True, False, False]
    assert g.status == GoalStatus.active
    gp.apply_progress(g, current_value=Decimal(100))
    assert g.status == GoalStatus.completed and g.completed_at is not None
    assert g.milestones[1].is_completed


def test_progress_reopen_and_floor():
    g = make_goal(current_value=Decimal(100), status=GoalStatus.completed, completed_at=datetime.now(timezone.utc))
    gp.apply_progress(g, increment=Decimal(-40))
    assert g.status == GoalStatus.active and g.completed_at is None
    gp.apply_progress(g, increment=Decimal(-500))
    assert g.current_value == Decimal(0)


def test_deadline_helpers():
    today = date(2025, 1, 15)
    g = make_goal(start_date=date(2025, 1, 1), deadline=date(2025, 1, 31), current_value=Decimal(10))
    assert gp.days_remaining(g, today) == 16
    assert not gp.is_overdue(g, today)
    assert gp.on_track(g, today) is False  # expected ~46.7%
    g.current_value = Decimal(60)
    assert gp.on_track(g, today) is True
    assert gp.is_overdue(g, date(2025, 2, 5))
    assert gp.on_track(make_goal(), today) is None


def test_set_milestone_completed_bumps_value():
    m = ms(Decimal(40))
    g = make_goal(milestones=[m])
    gp.set_milestone_completed(g, m, True)
    assert g.current_value == Decimal(40) and m.completed_at is not None
    gp.set_milestone_completed(g, m, False)
    assert not m.is_completed and m.completed_at is None
