"""Pydantic v2 schemas for the analytics API: /api/v1/analytics/*."""
from datetime import date
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

Granularity = Literal["daily", "weekly", "monthly"]


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ----------------------------------------------------------------- tasks
class TrendPoint(_Out):
    bucket: date
    created: int = 0
    planned: int = 0
    completed: int = 0
    completion_rate: float = Field(0.0, ge=0, le=100)


class TaskAnalytics(_Out):
    start: date
    end: date
    granularity: Granularity
    total: int
    completed: int
    in_progress: int
    overdue: int
    completion_rate: float = Field(ge=0, le=100)
    by_status: Dict[str, int]
    by_priority: Dict[str, int]
    trend: List[TrendPoint]


# ----------------------------------------------------------------- time
class BreakdownItem(_Out):
    key: str
    label: str
    minutes: int
    share: float = Field(ge=0, le=100)
    color: Optional[str] = None


class DayMinutes(_Out):
    date: date
    minutes: int


class TimeAnalytics(_Out):
    start: date
    end: date
    total_minutes: int
    by_category: List[BreakdownItem]
    by_project: List[BreakdownItem]
    by_day: List[DayMinutes]


# ----------------------------------------------------------------- habits
class HabitStat(_Out):
    id: str
    name: str
    color: str
    frequency: str
    current_streak: int
    longest_streak: int
    completions: int
    expected: int
    consistency_score: float = Field(ge=0, le=100)


class HeatmapCell(_Out):
    date: date
    count: int


class HabitAnalytics(_Out):
    start: date
    end: date
    active_habits: int
    overall_consistency: float = Field(ge=0, le=100)
    best_streak: int
    habits: List[HabitStat]
    heatmap: List[HeatmapCell]


# ----------------------------------------------------------------- calendar
class DayLoad(_Out):
    date: date
    scheduled_minutes: int
    event_count: int


class HeatCell(_Out):
    weekday: int = Field(ge=0, le=6, description="0 = Monday")
    hour: int = Field(ge=0, le=23)
    minutes: int


class FreeBlock(_Out):
    date: date
    start_hour: float
    end_hour: float
    minutes: int


class CalendarAnalytics(_Out):
    start: date
    end: date
    work_start_hour: int
    work_end_hour: int
    total_scheduled_hours: float
    avg_daily_hours: float
    meeting_density: float
    utilization_pct: float
    busiest_day: Optional[date] = None
    busiest_hour: Optional[int] = None
    daily: List[DayLoad]
    heatmap: List[HeatCell]
    free_blocks: List[FreeBlock]


# ----------------------------------------------------------------- dashboard
class DashboardKPIs(_Out):
    completion_rate: float
    tasks_completed: int
    overdue_tasks: int
    focus_hours: float
    best_streak: int
    habit_consistency: float
    utilization_pct: float


class DashboardAnalytics(_Out):
    start: date
    end: date
    granularity: Granularity
    kpis: DashboardKPIs
    tasks: TaskAnalytics
    time: TimeAnalytics
    habits: HabitAnalytics
    calendar: CalendarAnalytics
