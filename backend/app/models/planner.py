"""Planner domain models: TimeBlock, DailyPriority, WeeklyObjective."""
import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UUIDMixin
from app.models.task import Task


class TimeBlock(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "time_blocks"
    __table_args__ = (
        CheckConstraint("end_time > start_time", name="ck_time_blocks_range"),
        Index("ix_time_blocks_user_start", "user_id", "start_time"),
        Index("ix_time_blocks_task", "task_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    color: Mapped[str] = mapped_column(String(9), nullable=False, default="#6366f1")
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    event_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)


class DailyPriority(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "daily_priorities"
    __table_args__ = (
        CheckConstraint("position BETWEEN 1 AND 3", name="ck_daily_priorities_position"),
        UniqueConstraint("user_id", "priority_date", "position", name="uq_daily_priorities_slot"),
        UniqueConstraint("user_id", "priority_date", "task_id", name="uq_daily_priorities_task"),
        Index("ix_daily_priorities_user_date", "user_id", "priority_date"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False
    )
    priority_date: Mapped[date] = mapped_column(Date, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    task: Mapped[Task] = relationship(lazy="selectin")


class WeeklyObjective(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "weekly_objectives"
    __table_args__ = (Index("ix_weekly_objectives_user_week", "user_id", "week_start"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    week_start: Mapped[date] = mapped_column(Date, nullable=False)  # always a Monday
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
