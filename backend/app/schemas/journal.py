"""Pydantic v2 schemas for the journal module."""
from datetime import date, datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _clean_tags(v: Optional[List[str]]) -> Optional[List[str]]:
    if v is None:
        return v
    seen: List[str] = []
    for t in v:
        t = t.strip().lower()
        if t and t not in seen:
            seen.append(t[:64])
    return seen


class JournalBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    content: str = Field(default="", max_length=100_000)
    entry_date: Optional[date] = None
    mood: Optional[int] = Field(default=None, ge=1, le=5)
    energy_level: Optional[int] = Field(default=None, ge=1, le=5)
    tags: List[str] = Field(default_factory=list, max_length=20)
    is_pinned: bool = False
    linked_task_id: Optional[UUID] = None
    linked_event_id: Optional[UUID] = None
    linked_project_id: Optional[UUID] = None

    _norm_tags = field_validator("tags")(_clean_tags)


class JournalEntryCreate(JournalBase):
    pass


class JournalEntryUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    content: Optional[str] = Field(default=None, max_length=100_000)
    entry_date: Optional[date] = None
    mood: Optional[int] = Field(default=None, ge=1, le=5)
    energy_level: Optional[int] = Field(default=None, ge=1, le=5)
    tags: Optional[List[str]] = Field(default=None, max_length=20)
    is_pinned: Optional[bool] = None
    linked_task_id: Optional[UUID] = None
    linked_event_id: Optional[UUID] = None
    linked_project_id: Optional[UUID] = None

    _norm_tags = field_validator("tags")(_clean_tags)


class JournalEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    entry_date: date
    title: str
    content: str
    mood: Optional[int] = None
    energy_level: Optional[int] = None
    tags: List[str] = Field(default_factory=list)
    is_pinned: bool = False
    linked_task_id: Optional[UUID] = None
    linked_event_id: Optional[UUID] = None
    linked_project_id: Optional[UUID] = None
    created_at: datetime
    updated_at: datetime


class JournalEntryList(BaseModel):
    items: List[JournalEntryOut]
    total: int
    page: int
    page_size: int


class JournalStats(BaseModel):
    total_entries: int
    average_mood: Optional[float] = None
    average_energy: Optional[float] = None
    current_streak_days: int = 0
    entries_last_30_days: int = 0
