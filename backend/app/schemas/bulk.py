"""Pydantic v2 schemas for /api/v1/bulk."""
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class BulkActionName(str, Enum):
    delete = "delete"
    archive = "archive"
    unarchive = "unarchive"
    restore = "restore"
    move = "move"
    update = "update"


class BulkModelName(str, Enum):
    tasks = "tasks"
    events = "events"
    projects = "projects"
    notes = "notes"
    habits = "habits"
    goals = "goals"
    journal = "journal"


class BulkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: BulkActionName
    model: BulkModelName
    ids: List[UUID] = Field(min_length=1, max_length=500)
    payload: Dict[str, Any] = Field(default_factory=dict, description="update: fields; move: {target_id, field?}")
    confirm: bool = Field(False, description="Must be true for destructive actions (delete)")


class BulkFailure(BaseModel):
    id: str
    reason: str


class BulkOperationInfo(BaseModel):
    operation_id: str
    action: str
    model: str
    count: int
    created_at: str


class BulkResult(BaseModel):
    operation_id: str
    action: str
    model: str
    requested: int
    succeeded: List[str]
    failed: List[BulkFailure]
    undoable: bool
    can_undo: bool
    can_redo: bool
    next_undo: Optional[BulkOperationInfo] = None
    next_redo: Optional[BulkOperationInfo] = None


class BulkHistoryState(BaseModel):
    can_undo: bool
    can_redo: bool
    next_undo: Optional[BulkOperationInfo] = None
    next_redo: Optional[BulkOperationInfo] = None
