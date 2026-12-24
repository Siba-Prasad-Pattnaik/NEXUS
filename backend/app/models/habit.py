"""Habit domain models: Habit, HabitLog, HabitReminder."""
import uuid
from datetime import date, datetime, time
from typing import List, Optional

from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text, Time, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base

HABIT_FREQUENCIES = ("daily", "weekly", "custom")


class Habit(Base):
    __tablename__ = "habits"
    __table_args__ = (
        CheckConstraint("frequency IN ('daily','weekly','custom')", name="ck_habits_frequency"),
        CheckConstraint("target_per_period >= 1", name="ck_habits_target"),
        Index("ix_habits_user", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    color: Mapped[str] = mapped_column(String(9), nullable=False, default="#f59e0b")
    icon: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    frequency: Mapped[str] = mapped_column(String(10), nullable=False, default="daily")
    # ISO weekdays 1..7 (Mon..Sun) for weekly/custom habits; empty = every day
    days_of_week: Mapped[List[int]] = mapped_column(ARRAY(Integer), nullable=False, default=list)
    target_per_period: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    current_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    longest_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    logs: Mapped[List["HabitLog"]] = relationship(
        back_populates="habit", cascade="all, delete-orphan", lazy="selectin", order_by="HabitLog.log_date"
    )
    reminders: Mapped[List["HabitReminder"]] = relationship(
        back_populates="habit", cascade="all, delete-orphan", lazy="selectin"
    )


class HabitLog(Base):
    __tablename__ = "habit_logs"
    __table_args__ = (
        UniqueConstraint("habit_id", "log_date", name="uq_habit_logs_habit_date"),
        Index("ix_habit_logs_habit_date", "habit_id", "log_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    habit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("habits.id", ondelete="CASCADE"), nullable=False
    )
    log_date: Mapped[date] = mapped_column(Date, nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    note: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    habit: Mapped[Habit] = relationship(back_populates="logs")


class HabitReminder(Base):
    __tablename__ = "habit_reminders"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    habit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("habits.id", ondelete="CASCADE"), nullable=False, index=True
    )
    remind_at: Mapped[time] = mapped_column(Time, nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    habit: Mapped[Habit] = relationship(back_populates="reminders")
