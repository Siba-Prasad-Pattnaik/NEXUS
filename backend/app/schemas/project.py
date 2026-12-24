"""Project schemas with validation."""
from datetime import date, datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ProjectStatus = Literal["planning", "active", "on_hold", "completed", "archived"]
_COLOR_RE = r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$"


class MilestoneBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    due_date: Optional[date] = None
    sort_order: int = 0


class MilestoneCreate(MilestoneBase):
    is_completed: bool = False


class MilestoneUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    due_date: Optional[date] = None
    is_completed: Optional[bool] = None
    sort_order: Optional[int] = None


class MilestoneOut(MilestoneBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    project_id: UUID
    is_completed: bool
    completed_at: Optional[datetime] = None


class GoalBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    target_value: int = Field(1, gt=0)
    current_value: int = Field(0, ge=0)
    unit: Optional[str] = Field(None, max_length=32)


class GoalCreate(GoalBase):
    pass


class GoalUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    target_value: Optional[int] = Field(None, gt=0)
    current_value: Optional[int] = Field(None, ge=0)
    unit: Optional[str] = Field(None, max_length=32)


class GoalOut(GoalBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    project_id: UUID


class ProjectBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    color: str = Field("#6366f1", pattern=_COLOR_RE)
    status: ProjectStatus = "active"
    start_date: Optional[date] = None
    due_date: Optional[date] = None

    @model_validator(mode="after")
    def _dates(self):
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("due_date must be on or after start_date")
        return self


class ProjectCreate(ProjectBase):
    milestones: List[MilestoneCreate] = Field(default_factory=list)
    goals: List[GoalCreate] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be blank")
        return v


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    color: Optional[str] = Field(None, pattern=_COLOR_RE)
    status: Optional[ProjectStatus] = None
    start_date: Optional[date] = None
    due_date: Optional[date] = None


class ProjectOut(ProjectBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    user_id: UUID
    created_at: datetime
    updated_at: datetime
    milestones: List[MilestoneOut] = Field(default_factory=list)
    goals: List[GoalOut] = Field(default_factory=list)
    progress: float = 0.0
    milestone_count: int = 0
    completed_milestones: int = 0
    task_count: int = 0
