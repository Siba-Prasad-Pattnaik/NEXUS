"""Habit schemas with validation."""
from datetime import date, datetime, time
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

HabitFrequency = Literal["daily", "weekly", "custom"]
_COLOR_RE = r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$"


class ReminderIn(BaseModel):
    remind_at: time
    is_enabled: bool = True


class ReminderOut(ReminderIn):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class HabitBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    color: str = Field("#f59e0b", pattern=_COLOR_RE)
    icon: Optional[str] = Field(None, max_length=32)
    frequency: HabitFrequency = "daily"
    days_of_week: List[int] = Field(default_factory=list)
    target_per_period: int = Field(1, ge=1, le=100)

    @field_validator("days_of_week")
    @classmethod
    def _days(cls, v: List[int]) -> List[int]:
        if any(d < 1 or d > 7 for d in v):
            raise ValueError("days_of_week values must be ISO weekdays 1..7")
        return sorted(set(v))

    @model_validator(mode="after")
    def _freq(self):
        if self.frequency == "custom" and not self.days_of_week:
            raise ValueError("custom frequency requires days_of_week")
        return self


class HabitCreate(HabitBase):
    reminders: List[ReminderIn] = Field(default_factory=list)


class HabitUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    color: Optional[str] = Field(None, pattern=_COLOR_RE)
    icon: Optional[str] = Field(None, max_length=32)
    frequency: Optional[HabitFrequency] = None
    days_of_week: Optional[List[int]] = None
    target_per_period: Optional[int] = Field(None, ge=1, le=100)
    is_archived: Optional[bool] = None
    reminders: Optional[List[ReminderIn]] = None

    @field_validator("days_of_week")
    @classmethod
    def _days(cls, v):
        if v is not None and any(d < 1 or d > 7 for d in v):
            raise ValueError("days_of_week values must be ISO weekdays 1..7")
        return sorted(set(v)) if v is not None else v


class HabitCompleteIn(BaseModel):
    log_date: Optional[date] = None
    count: int = Field(1, ge=1, le=100)
    note: Optional[str] = Field(None, max_length=500)


class HabitLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    habit_id: UUID
    log_date: date
    count: int
    note: Optional[str] = None


class HabitOut(HabitBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    user_id: UUID
    current_streak: int
    longest_streak: int
    is_archived: bool
    created_at: datetime
    reminders: List[ReminderOut] = Field(default_factory=list)
    logs: List[HabitLogOut] = Field(default_factory=list)
    completed_today: bool = False
    completion_rate_30d: float = 0.0
