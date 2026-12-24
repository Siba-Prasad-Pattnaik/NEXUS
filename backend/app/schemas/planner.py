"""Pydantic v2 schemas for the planner (time blocks, daily priorities, weekly objectives)."""
import uuid
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.task import TaskBrief


class TimeBlockCreate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    notes: Optional[str] = Field(default=None, max_length=5000)
    color: str = Field(default="#6366f1", pattern=r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")
    start_time: datetime
    end_time: datetime
    task_id: Optional[uuid.UUID] = None

    @model_validator(mode="after")
    def _check(self):
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        if (self.end_time - self.start_time).total_seconds() > 24 * 3600:
            raise ValueError("a time block cannot exceed 24 hours")
        if not self.title and not self.task_id:
            raise ValueError("title is required when no task is linked")
        return self


class TimeBlockUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    notes: Optional[str] = Field(default=None, max_length=5000)
    color: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    task_id: Optional[uuid.UUID] = None


class TimeBlockOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    task_id: Optional[uuid.UUID] = None
    event_id: Optional[uuid.UUID] = None
    title: str
    notes: Optional[str] = None
    color: str
    start_time: datetime
    end_time: datetime
    created_at: datetime
    updated_at: datetime


class DailyPriorityCreate(BaseModel):
    task_id: uuid.UUID
    date: date
    position: Optional[int] = Field(default=None, ge=1, le=3)


class DailyPriorityReplace(BaseModel):
    date: date
    task_ids: List[uuid.UUID] = Field(default_factory=list, max_length=3)


class DailyPriorityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    task_id: uuid.UUID
    priority_date: date
    position: int
    task: TaskBrief


class WeeklyObjectiveCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=2000)
    week_start: Optional[date] = None


class WeeklyObjectiveUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=2000)
    is_completed: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0)


class WeeklyObjectiveOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    week_start: date
    title: str
    description: Optional[str] = None
    is_completed: bool
    sort_order: int


class WeeklyStats(BaseModel):
    tasks_due: int = 0
    tasks_completed: int = 0
    tasks_scheduled: int = 0
    scheduled_minutes: int = 0
    completion_rate: float = 0.0


class WeeklyOverview(BaseModel):
    week_start: date
    week_end: date
    objectives: List[WeeklyObjectiveOut]
    stats: WeeklyStats
