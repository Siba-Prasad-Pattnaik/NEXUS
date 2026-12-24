"""Notification schemas."""
from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class NotificationCreate(BaseModel):
    type: str = Field("info", max_length=50)
    title: str = Field(..., min_length=1, max_length=255)
    body: Optional[str] = None
    entity_type: Optional[str] = Field(None, max_length=50)
    entity_id: Optional[UUID] = None
    payload: Optional[Dict[str, Any]] = None


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    type: str
    title: str
    body: Optional[str] = None
    entity_type: Optional[str] = None
    entity_id: Optional[UUID] = None
    payload: Optional[Dict[str, Any]] = None
    is_read: bool
    read_at: Optional[datetime] = None
    created_at: datetime


class NotificationList(BaseModel):
    items: List[NotificationOut]
    total: int
    unread: int
    page: int
    page_size: int


class PreferencesOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    email_enabled: bool = True
    push_enabled: bool = True
    reminders_enabled: bool = True
    default_reminder_minutes: int = 15


class PreferencesUpdate(BaseModel):
    email_enabled: Optional[bool] = None
    push_enabled: Optional[bool] = None
    reminders_enabled: Optional[bool] = None
    default_reminder_minutes: Optional[int] = Field(None, ge=0, le=10080)
