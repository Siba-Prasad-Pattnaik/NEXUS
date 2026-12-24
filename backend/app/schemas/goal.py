"""Pydantic v2 schemas for the Personal Goals module."""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.goal import GoalCategory, GoalStatus


class MilestoneBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    target_value: Optional[Decimal] = Field(default=None, gt=0)
    due_date: Optional[date] = None
    position: Optional[int] = Field(default=None, ge=0)


class MilestoneCreate(MilestoneBase):
    pass


class MilestoneUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    target_value: Optional[Decimal] = Field(default=None, gt=0)
    due_date: Optional[date] = None
    position: Optional[int] = Field(default=None, ge=0)
    is_completed: Optional[bool] = None


class MilestoneRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    goal_id: uuid.UUID
    title: str
    target_value: Optional[Decimal] = None
    due_date: Optional[date] = None
    position: int
    is_completed: bool
    completed_at: Optional[datetime] = None


class GoalBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = None
    category: GoalCategory = GoalCategory.personal
    color: Optional[str] = Field(default=None, max_length=16)
    target_value: Decimal = Field(default=Decimal(100), gt=0)
    current_value: Decimal = Field(default=Decimal(0), ge=0)
    unit: Optional[str] = Field(default=None, max_length=32)
    start_date: Optional[date] = None
    deadline: Optional[date] = None

    @model_validator(mode="after")
    def _check_dates(self):
        if self.start_date and self.deadline and self.deadline < self.start_date:
            raise ValueError("deadline must be on or after start_date")
        return self


class GoalCreate(GoalBase):
    milestones: List[MilestoneCreate] = Field(default_factory=list, max_length=50)


class GoalUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = None
    category: Optional[GoalCategory] = None
    status: Optional[GoalStatus] = None
    color: Optional[str] = Field(default=None, max_length=16)
    target_value: Optional[Decimal] = Field(default=None, gt=0)
    unit: Optional[str] = Field(default=None, max_length=32)
    start_date: Optional[date] = None
    deadline: Optional[date] = None


class ProgressUpdate(BaseModel):
    """Set an absolute value, or add a delta (exactly one must be supplied)."""

    current_value: Optional[Decimal] = Field(default=None, ge=0)
    increment: Optional[Decimal] = None

    @model_validator(mode="after")
    def _exactly_one(self):
        if (self.current_value is None) == (self.increment is None):
            raise ValueError("provide exactly one of current_value or increment")
        return self


class GoalRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    title: str
    description: Optional[str] = None
    category: GoalCategory
    status: GoalStatus
    color: Optional[str] = None
    target_value: Decimal
    current_value: Decimal
    unit: Optional[str] = None
    start_date: Optional[date] = None
    deadline: Optional[date] = None
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    milestones: List[MilestoneRead] = Field(default_factory=list)
    # computed
    progress_percent: float = 0.0
    milestones_total: int = 0
    milestones_completed: int = 0
    milestone_progress_percent: float = 0.0
    days_remaining: Optional[int] = None
    is_overdue: bool = False
    on_track: Optional[bool] = None


class GoalListMeta(BaseModel):
    total: int
    limit: int
    offset: int


class CategoryBreakdown(BaseModel):
    category: GoalCategory
    count: int
    avg_progress_percent: float


class GoalDashboard(BaseModel):
    total: int
    active: int
    completed: int
    paused: int
    abandoned: int
    overdue: int
    due_soon: int
    completion_rate: float
    avg_progress_percent: float
    by_category: List[CategoryBreakdown]
    upcoming_milestones: List[Dict[str, Any]]
    top_goals: List[GoalRead]


class Envelope(BaseModel):
    success: bool = True
    data: Any = None
    error: Optional[Any] = None
    meta: Dict[str, Any] = Field(default_factory=dict)
