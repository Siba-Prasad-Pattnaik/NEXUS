"""Analytics calculations (pure functions over plain row dataclasses).

The repository layer fetches rows; everything here is deterministic and
unit-testable without a database.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, Iterable, List, Optional, Set, Tuple

from app.schemas.analytics import (
    BreakdownItem, CalendarAnalytics, DashboardAnalytics, DashboardKPIs, DayLoad, DayMinutes, FreeBlock,
    HabitAnalytics, HabitStat, HeatCell, HeatmapCell, TaskAnalytics, TimeAnalytics, TrendPoint,
)

UTC = timezone.utc
WORK_START, WORK_END = 9, 17
MIN_FREE_MINUTES = 30


# ------------------------------------------------------------------ rows
@dataclass
class TaskRow:
    created_at: datetime
    completed_at: Optional[datetime]
    due_date: Optional[datetime]
    status: str
    priority: str


@dataclass
class BlockRow:
    start: datetime
    end: datetime
    category: Optional[str] = None  # task priority when linked to a task
    project_id: Optional[str] = None
    project_name: Optional[str] = None
    color: Optional[str] = None


@dataclass
class HabitRow:
    id: str
    name: str
    color: str
    frequency: str
    days_of_week: List[int]
    target_per_period: int
    created_on: date
    logs: Dict[date, int] = field(default_factory=dict)


# ------------------------------------------------------------------ helpers
def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def _day(dt: datetime) -> date:
    return _utc(dt).date()


def _days(start: date, end: date) -> Iterable[date]:
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


def _monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def bucket_start(d: date, granularity: str) -> date:
    if granularity == "weekly":
        return _monday(d)
    if granularity == "monthly":
        return d.replace(day=1)
    return d


def _next_bucket(d: date, granularity: str) -> date:
    if granularity == "weekly":
        return d + timedelta(days=7)
    if granularity == "monthly":
        return date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    return d + timedelta(days=1)


def _rate(done: int, total: int) -> float:
    return round(min(100.0, 100.0 * done / total), 1) if total else 0.0


def _is_done(t: TaskRow) -> bool:
    return t.status == "done" or t.completed_at is not None


def _target_day(t: TaskRow) -> date:
    return _day(t.due_date or t.created_at)


# ------------------------------------------------------------------ tasks
def task_analytics(
    tasks: List[TaskRow], start: date, end: date, granularity: str = "daily", now: Optional[datetime] = None
) -> TaskAnalytics:
    now = _utc(now or datetime.now(UTC))
    planned_tasks = [t for t in tasks if t.status != "cancelled" and start <= _target_day(t) <= end]

    planned: Dict[date, int] = defaultdict(int)
    done: Dict[date, int] = defaultdict(int)
    completed: Dict[date, int] = defaultdict(int)
    created: Dict[date, int] = defaultdict(int)
    for t in tasks:
        if t.status == "cancelled":
            continue
        td = _target_day(t)
        if start <= td <= end:
            b = bucket_start(td, granularity)
            planned[b] += 1
            if _is_done(t):
                done[b] += 1
        if t.completed_at and start <= _day(t.completed_at) <= end:
            completed[bucket_start(_day(t.completed_at), granularity)] += 1
        if start <= _day(t.created_at) <= end:
            created[bucket_start(_day(t.created_at), granularity)] += 1

    trend: List[TrendPoint] = []
    b = bucket_start(start, granularity)
    while b <= end:
        trend.append(TrendPoint(
            bucket=b, created=created[b], planned=planned[b], completed=completed[b],
            completion_rate=_rate(done[b], planned[b]),
        ))
        b = _next_bucket(b, granularity)

    by_status: Dict[str, int] = defaultdict(int)
    by_priority: Dict[str, int] = defaultdict(int)
    overdue = 0
    for t in planned_tasks:
        by_status[t.status] += 1
        by_priority[t.priority] += 1
        if t.status not in ("done", "cancelled") and t.due_date and _utc(t.due_date) < now:
            overdue += 1
    n_done = sum(1 for t in planned_tasks if _is_done(t))
    return TaskAnalytics(
        start=start, end=end, granularity=granularity, total=len(planned_tasks), completed=n_done,
        in_progress=by_status.get("in_progress", 0), overdue=overdue,
        completion_rate=_rate(n_done, len(planned_tasks)),
        by_status=dict(by_status), by_priority=dict(by_priority), trend=trend,
    )


# ------------------------------------------------------------------ time
def _clip_minutes(b: BlockRow, start: date, end: date) -> Tuple[date, float]:
    lo = datetime.combine(start, time.min, tzinfo=UTC)
    hi = datetime.combine(end + timedelta(days=1), time.min, tzinfo=UTC)
    s, e = max(_utc(b.start), lo), min(_utc(b.end), hi)
    return s.date(), max(0.0, (e - s).total_seconds() / 60)


def _items(acc: Dict[str, Tuple[str, float, Optional[str]]], total: float) -> List[BreakdownItem]:
    out = [
        BreakdownItem(key=k, label=label, minutes=int(round(m)), share=round(100 * m / total, 1) if total else 0.0,
                      color=color)
        for k, (label, m, color) in acc.items() if m > 0
    ]
    return sorted(out, key=lambda i: i.minutes, reverse=True)


def time_analytics(blocks: List[BlockRow], start: date, end: date) -> TimeAnalytics:
    cat: Dict[str, Tuple[str, float, Optional[str]]] = {}
    proj: Dict[str, Tuple[str, float, Optional[str]]] = {}
    per_day: Dict[date, float] = defaultdict(float)
    total = 0.0
    for b in blocks:
        day, mins = _clip_minutes(b, start, end)
        if mins <= 0:
            continue
        total += mins
        per_day[day] += mins
        ck = b.category or "unassigned"
        label, m, c = cat.get(ck, (ck.replace("_", " ").title(), 0.0, None))
        cat[ck] = (label, m + mins, c)
        pk = b.project_id or "none"
        label, m, c = proj.get(pk, (b.project_name or "No project", 0.0, b.color))
        proj[pk] = (label, m + mins, c)
    return TimeAnalytics(
        start=start, end=end, total_minutes=int(round(total)),
        by_category=_items(cat, total), by_project=_items(proj, total),
        by_day=[DayMinutes(date=d, minutes=int(round(per_day[d]))) for d in _days(start, end)],
    )


# ------------------------------------------------------------------ habits
def _scheduled(d: date, days: List[int]) -> bool:
    return not days or d.isoweekday() in days


def _week_based(h: HabitRow) -> bool:
    return h.frequency != "daily" and not h.days_of_week


def _week_counts(logs: Dict[date, int]) -> Dict[date, int]:
    wk: Dict[date, int] = defaultdict(int)
    for d, c in logs.items():
        wk[_monday(d)] += c
    return wk


def current_streak(h: HabitRow, today: date) -> int:
    """Consecutive scheduled days (or weeks) completed, with a grace period for the current one."""
    if _week_based(h):
        wk, w, streak = _week_counts(h.logs), _monday(today), 0
        if wk.get(w, 0) < h.target_per_period:
            w -= timedelta(days=7)
        while wk.get(w, 0) >= h.target_per_period:
            streak += 1
            w -= timedelta(days=7)
        return streak
    done = {d for d, c in h.logs.items() if c > 0}
    d = today
    if _scheduled(d, h.days_of_week) and d not in done:
        d -= timedelta(days=1)
    streak = 0
    for _ in range(3700):
        if not _scheduled(d, h.days_of_week):
            d -= timedelta(days=1)
            continue
        if d not in done:
            break
        streak += 1
        d -= timedelta(days=1)
    return streak


def longest_streak(h: HabitRow) -> int:
    if not h.logs:
        return 0
    if _week_based(h):
        wk = _week_counts(h.logs)
        w, last, best, run = min(wk), max(wk), 0, 0
        while w <= last:
            run = run + 1 if wk.get(w, 0) >= h.target_per_period else 0
            best = max(best, run)
            w += timedelta(days=7)
        return best
    done = {d for d, c in h.logs.items() if c > 0}
    best = run = 0
    for d in _days(min(done), max(done)) if done else []:
        if not _scheduled(d, h.days_of_week):
            continue
        run = run + 1 if d in done else 0
        best = max(best, run)
    return best


def consistency(h: HabitRow, start: date, end: date) -> Tuple[int, int, float]:
    """Return (completions, expected, score%) within the window, from the habit's creation date."""
    first = max(start, h.created_on)
    if first > end:
        return 0, 0, 0.0
    if _week_based(h):
        weeks = ((_monday(end) - _monday(first)).days // 7) + 1
        wk = _week_counts({d: c for d, c in h.logs.items() if first <= d <= end})
        expected = weeks * h.target_per_period
        done = sum(min(c, h.target_per_period) for c in wk.values())
    else:
        sched = [d for d in _days(first, end) if _scheduled(d, h.days_of_week)]
        expected = len(sched)
        done = sum(1 for d in sched if h.logs.get(d, 0) > 0)
    return done, expected, _rate(done, expected)


def habit_analytics(habits: List[HabitRow], start: date, end: date, today: Optional[date] = None) -> HabitAnalytics:
    today = today or datetime.now(UTC).date()
    stats: List[HabitStat] = []
    heat: Dict[date, int] = defaultdict(int)
    tot_done = tot_expected = 0
    for h in habits:
        done, expected, score = consistency(h, start, end)
        tot_done, tot_expected = tot_done + done, tot_expected + expected
        for d, c in h.logs.items():
            if start <= d <= end:
                heat[d] += c
        stats.append(HabitStat(
            id=h.id, name=h.name, color=h.color, frequency=h.frequency,
            current_streak=current_streak(h, today), longest_streak=longest_streak(h),
            completions=done, expected=expected, consistency_score=score,
        ))
    stats.sort(key=lambda s: (-s.consistency_score, -s.current_streak, s.name))
    return HabitAnalytics(
        start=start, end=end, active_habits=len(habits), overall_consistency=_rate(tot_done, tot_expected),
        best_streak=max((s.longest_streak for s in stats), default=0), habits=stats,
        heatmap=[HeatmapCell(date=d, count=heat[d]) for d in _days(start, end)],
    )


# ------------------------------------------------------------------ calendar
def _merge(intervals: List[Tuple[datetime, datetime]]) -> List[Tuple[datetime, datetime]]:
    merged: List[Tuple[datetime, datetime]] = []
    for s, e in sorted(intervals):
        if merged and s <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))
    return merged


def calendar_analytics(
    blocks: List[BlockRow], start: date, end: date, work_start: int = WORK_START, work_end: int = WORK_END
) -> CalendarAnalytics:
    lo = datetime.combine(start, time.min, tzinfo=UTC)
    hi = datetime.combine(end + timedelta(days=1), time.min, tzinfo=UTC)
    per_day: Dict[date, float] = defaultdict(float)
    per_day_n: Dict[date, int] = defaultdict(int)
    heat: Dict[Tuple[int, int], float] = defaultdict(float)
    work_iv: Dict[date, List[Tuple[datetime, datetime]]] = defaultdict(list)

    for b in blocks:
        s, e = max(_utc(b.start), lo), min(_utc(b.end), hi)
        if e <= s:
            continue
        per_day_n[s.date()] += 1
        cur = s
        while cur < e:
            nxt = min(e, cur.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1))
            mins = (nxt - cur).total_seconds() / 60
            per_day[cur.date()] += mins
            heat[(cur.weekday(), cur.hour)] += mins
            cur = nxt
        for d in _days(s.date(), (e - timedelta(microseconds=1)).date()):
            if d.weekday() >= 5:
                continue
            ws = datetime.combine(d, time(work_start), tzinfo=UTC)
            we = datetime.combine(d, time(work_end), tzinfo=UTC)
            cs, ce = max(s, ws), min(e, we)
            if ce > cs:
                work_iv[d].append((cs, ce))

    work_days = [d for d in _days(start, end) if d.weekday() < 5]
    work_minutes_total = len(work_days) * (work_end - work_start) * 60
    busy_minutes = sum(sum((e - s).total_seconds() for s, e in _merge(iv)) / 60 for iv in work_iv.values())
    capacity = work_minutes_total or 1

    free_blocks: List[FreeBlock] = []
    for d in work_days:
        cursor = datetime.combine(d, time(work_start), tzinfo=UTC)
        day_end = datetime.combine(d, time(work_end), tzinfo=UTC)
        for s, e in _merge(work_iv.get(d, [])) + [(day_end, day_end)]:
            gap = (s - cursor).total_seconds() / 60
            if gap >= MIN_FREE_MINUTES:
                free_blocks.append(FreeBlock(
                    date=d, start_hour=round(cursor.hour + cursor.minute / 60, 2),
                    end_hour=round(s.hour + s.minute / 60, 2), minutes=int(gap),
                ))
            cursor = max(cursor, e)

    total_minutes = sum(per_day.values())
    n_events = sum(per_day_n.values())
    by_hour: Dict[int, float] = defaultdict(float)
    for (_, hour), m in heat.items():
        by_hour[hour] += m
    busiest_day = max(per_day, key=lambda d: per_day[d]) if per_day else None
    busiest_hour = max(by_hour, key=lambda h: by_hour[h]) if by_hour else None
    work_hours_total = len(work_days) * (work_end - work_start)
    n_days = max(1, (end - start).days + 1)

    return CalendarAnalytics(
        start=start, end=end, work_start_hour=work_start, work_end_hour=work_end,
        total_scheduled_hours=round(total_minutes / 60, 1),
        avg_daily_hours=round(total_minutes / 60 / n_days, 2),
        meeting_density=round(n_events / work_hours_total, 3) if work_hours_total else 0.0,
        utilization_pct=_rate(int(busy_minutes), int(capacity)) if work_minutes_total else 0.0,
        busiest_day=busiest_day, busiest_hour=busiest_hour,
        daily=[DayLoad(date=d, scheduled_minutes=int(round(per_day[d])), event_count=per_day_n[d])
               for d in _days(start, end)],
        heatmap=[HeatCell(weekday=w, hour=h, minutes=int(round(m))) for (w, h), m in sorted(heat.items())],
        free_blocks=free_blocks,
    )


# ------------------------------------------------------------------ dashboard
def dashboard_analytics(
    tasks: List[TaskRow], blocks: List[BlockRow], cal_blocks: List[BlockRow], habits: List[HabitRow],
    start: date, end: date, granularity: str = "daily", now: Optional[datetime] = None,
) -> DashboardAnalytics:
    now = _utc(now or datetime.now(UTC))
    t = task_analytics(tasks, start, end, granularity, now)
    tm = time_analytics(blocks, start, end)
    h = habit_analytics(habits, start, end, now.date())
    c = calendar_analytics(cal_blocks, start, end)
    return DashboardAnalytics(
        start=start, end=end, granularity=granularity,
        kpis=DashboardKPIs(
            completion_rate=t.completion_rate, tasks_completed=t.completed, overdue_tasks=t.overdue,
            focus_hours=round(tm.total_minutes / 60, 1), best_streak=h.best_streak,
            habit_consistency=h.overall_consistency, utilization_pct=c.utilization_pct,
        ),
        tasks=t, time=tm, habits=h, calendar=c,
    )
