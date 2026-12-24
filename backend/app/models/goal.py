"""Personal goals domain models."""
import enum
import uuid
from datetime import date, datetime
from typing import List, Optional

from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, Enum, ForeignKey, Index, Integer, Numeric, String, Text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UUIDMixin


class GoalStatus(str, enum.Enum):
    active = "active"
    completed = "completed"
    paused = "paused"
    abandoned = "abandoned"


class GoalCategory(str, enum.Enum):
    health = "health"
    career = "career"
    finance = "finance"
    learning = "learning"
    personal = "personal"
    other = "other"


class PersonalGoal(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "personal_goals"
    __table_args__ = (
        Index("ix_personal_goals_user_status", "user_id", "status"),
        Index("ix_personal_goals_user_deadline", "user_id", "deadline"),
        Index("ix_personal_goals_user_category", "user_id", "category"),
        CheckConstraint("target_value > 0", name="ck_goal_target_positive"),
        CheckConstraint("current_value >= 0", name="ck_goal_current_nonneg"),
    )

    # user_id intentionally has no DB-level FK here: the users table is owned by TASK-01.
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category: Mapped[GoalCategory] = mapped_column(
        Enum(GoalCategory, name="goal_category"), default=GoalCategory.personal, nullable=False
    )
    status: Mapped[GoalStatus] = mapped_column(
        Enum(GoalStatus, name="goal_status"), default=GoalStatus.active, nullable=False
    )
    color: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    target_value: Mapped[float] = mapped_column(Numeric(14, 2), default=100, nullable=False)
    current_value: Mapped[float] = mapped_column(Numeric(14, 2), default=0, nullable=False)
    unit: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    deadline: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    milestones: Mapped[List["GoalMilestone"]] = relationship(
        back_populates="goal", cascade="all, delete-orphan", order_by="GoalMilestone.position", lazy="selectin"
    )


class GoalMilestone(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "goal_milestones"
    __table_args__ = (Index("ix_goal_milestones_goal_position", "goal_id", "position"),)

    goal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("personal_goals.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    target_value: Mapped[Optional[float]] = mapped_column(Numeric(14, 2), nullable=True)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    goal: Mapped[PersonalGoal] = relationship(back_populates="milestones")
