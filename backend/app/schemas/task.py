"""Pydantic v2 schemas for tasks, subtasks and reminders."""
import uuid
from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

TaskStatus = Literal["todo", "in_progress", "done", "cancelled"]
TaskPriority = Literal["low", "medium", "high", "urgent"]


class SubtaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    is_completed: bool = False
    sort_order: Optional[int] = Field(default=None, ge=0)

    @field_validator("title")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("title must not be blank")
        return v


class SubtaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    is_completed: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0)


class SubtaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    task_id: uuid.UUID
    title: str
    is_completed: bool
    completed_at: Optional[datetime] = None
    sort_order: int


class ReminderIn(BaseModel):
    remind_at: datetime


class ReminderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    remind_at: datetime
    is_sent: bool


class TaskBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=10000)
    status: TaskStatus = "todo"
    priority: TaskPriority = "medium"
    due_date: Optional[datetime] = None
    project_id: Optional[uuid.UUID] = None
    parent_task_id: Optional[uuid.UUID] = None
    time_estimate: Optional[int] = Field(default=None, ge=0, le=10080, description="minutes")

    @field_validator("title")
    @classmethod
    def _strip_title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("title must not be blank")
        return v


class TaskCreate(TaskBase):
    subtasks: List[SubtaskCreate] = Field(default_factory=list, max_length=100)
    reminders: List[ReminderIn] = Field(default_factory=list, max_length=10)


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=10000)
    status: Optional[TaskStatus] = None
    priority: Optional[TaskPriority] = None
    due_date: Optional[datetime] = None
    project_id: Optional[uuid.UUID] = None
    parent_task_id: Optional[uuid.UUID] = None
    time_estimate: Optional[int] = Field(default=None, ge=0, le=10080)
    sort_order: Optional[int] = Field(default=None, ge=0)
    reminders: Optional[List[ReminderIn]] = Field(default=None, max_length=10)


class TaskScheduleIn(BaseModel):
    start_time: datetime
    end_time: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(default=None, ge=5, le=1440)
    create_time_block: bool = True

    @model_validator(mode="after")
    def _check(self):
        if self.end_time is not None and self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class TaskBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    title: str
    status: str
    priority: str
    due_date: Optional[datetime] = None
    time_estimate: Optional[int] = None
    scheduled_start: Optional[datetime] = None
    scheduled_end: Optional[datetime] = None


class TaskOut(TaskBrief):
    description: Optional[str] = None
    project_id: Optional[uuid.UUID] = None
    parent_task_id: Optional[uuid.UUID] = None
    event_id: Optional[uuid.UUID] = None
    completed_at: Optional[datetime] = None
    sort_order: int = 0
    created_at: datetime
    updated_at: datetime
    subtasks: List[SubtaskOut] = Field(default_factory=list)
    reminders: List[ReminderOut] = Field(default_factory=list)

    @computed_field  # type: ignore[misc]
    @property
    def is_scheduled(self) -> bool:
        return self.scheduled_start is not None

    @computed_field  # type: ignore[misc]
    @property
    def subtasks_total(self) -> int:
        return len(self.subtasks)

    @computed_field  # type: ignore[misc]
    @property
    def subtasks_completed(self) -> int:
        return sum(1 for s in self.subtasks if s.is_completed)
