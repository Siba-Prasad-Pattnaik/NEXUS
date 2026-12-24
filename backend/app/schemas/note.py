"""Note schemas."""
from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class TagOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    color: Optional[str] = None


def _clean_tags(v: Optional[List[str]]) -> Optional[List[str]]:
    if v is None:
        return v
    out: List[str] = []
    for t in v:
        t = t.strip().lstrip("#").lower()
        if t and len(t) <= 64 and t not in out:
            out.append(t)
    return out


class NoteBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    content: str = ""
    is_pinned: bool = False
    linked_task_id: Optional[UUID] = None
    linked_event_id: Optional[UUID] = None
    project_id: Optional[UUID] = None


class NoteCreate(NoteBase):
    tags: List[str] = Field(default_factory=list)

    _t = field_validator("tags")(lambda cls, v: _clean_tags(v))


class NoteUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    content: Optional[str] = None
    is_pinned: Optional[bool] = None
    linked_task_id: Optional[UUID] = None
    linked_event_id: Optional[UUID] = None
    project_id: Optional[UUID] = None
    tags: Optional[List[str]] = None

    _t = field_validator("tags")(lambda cls, v: _clean_tags(v))


class NoteOut(NoteBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    user_id: UUID
    created_at: datetime
    updated_at: datetime
    tags: List[TagOut] = Field(default_factory=list)
