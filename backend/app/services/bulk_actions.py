"""Global bulk actions service.

Applies one operation (delete / archive / unarchive / restore / move / update) to many rows of a
single domain model (tasks, events, projects, notes, habits, goals, journal).

Design notes
* Models are resolved lazily (importlib) so a domain whose model module has not landed yet is
  reported as ``available: false`` instead of breaking the whole service.
* Capabilities are derived from the actual table columns (``deleted_at``, ``is_archived``,
  ``status`` ...), so the service adapts to each model's conventions.
* Every query is scoped to ``user_id`` -> a user can never touch another user's rows.
* Undo/redo is snapshot based: before mutating, the previous values of the touched columns are
  stored per row. Undo writes the snapshot back; redo re-applies the original operation.
  History is kept per user in a bounded in-process store (hard deletes are not undoable).
"""
from __future__ import annotations

import importlib
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Any, Deque, Dict, List, Optional, Sequence, Tuple, Type

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

MAX_IDS = 500
HISTORY_LIMIT = 20

ACTIONS = ("delete", "archive", "unarchive", "restore", "move", "update")
DESTRUCTIVE_ACTIONS = frozenset({"delete"})


class BulkActionError(Exception):
    """Domain error carrying an HTTP-ish status code."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class ModelSpec:
    key: str
    module: str
    cls: str
    label: str
    update_fields: Tuple[str, ...] = ()
    move_fields: Tuple[str, ...] = ()
    archive_status: Optional[str] = None  # used when the model has no ``is_archived`` column
    active_status: str = "active"  # status restored by ``unarchive`` in that case


REGISTRY: Dict[str, ModelSpec] = {
    s.key: s
    for s in (
        ModelSpec("tasks", "app.models.task", "Task", "Tasks",
                  ("title", "description", "status", "priority", "due_date", "project_id", "time_estimate"),
                  ("project_id",), "archived", "todo"),
        ModelSpec("events", "app.models.event", "Event", "Events",
                  ("title", "description", "color", "calendar_id", "location"),
                  ("calendar_id",), "archived", "confirmed"),
        ModelSpec("projects", "app.models.project", "Project", "Projects",
                  ("name", "description", "color", "status", "start_date", "due_date"),
                  (), "archived", "active"),
        ModelSpec("notes", "app.models.note", "Note", "Notes",
                  ("title", "content", "is_pinned", "linked_task_id", "linked_event_id", "project_id"),
                  ("project_id",)),
        ModelSpec("habits", "app.models.habit", "Habit", "Habits",
                  ("name", "description", "color", "icon", "frequency", "target_per_period")),
        ModelSpec("goals", "app.models.goal", "PersonalGoal", "Goals",
                  ("title", "description", "category", "status", "color", "deadline"),
                  (), "abandoned", "active"),
        ModelSpec("journal", "app.models.journal", "JournalEntry", "Journal entries",
                  ("title", "content", "mood", "energy_level", "is_pinned", "tags")),
    )
}


# --------------------------------------------------------------------------- helpers
def load_model(spec: ModelSpec) -> Optional[Type[Any]]:
    """Lazily import the ORM class; ``None`` if the domain is not installed / not owned by a user."""
    try:
        cls = getattr(importlib.import_module(spec.module), spec.cls)
    except (ImportError, AttributeError):
        return None
    return cls if hasattr(cls, "__table__") and "user_id" in cls.__table__.c and "id" in cls.__table__.c else None


def _cols(model: Type[Any]) -> set:
    return set(model.__table__.c.keys())


def supported_actions(spec: ModelSpec, model: Type[Any]) -> List[str]:
    cols = _cols(model)
    out = ["delete", "update"] if spec.update_fields else ["delete"]
    if "deleted_at" in cols:
        out.append("restore")
    if "is_archived" in cols or (spec.archive_status and "status" in cols):
        out += ["archive", "unarchive"]
    if any(f in cols for f in spec.move_fields):
        out.append("move")
    return [a for a in ACTIONS if a in out]


def capabilities() -> List[Dict[str, Any]]:
    result = []
    for spec in REGISTRY.values():
        model = load_model(spec)
        result.append({
            "model": spec.key,
            "label": spec.label,
            "available": model is not None,
            "actions": supported_actions(spec, model) if model else [],
            "update_fields": [f for f in spec.update_fields if model and f in _cols(model)],
            "move_fields": [f for f in spec.move_fields if model and f in _cols(model)],
            "soft_delete": bool(model and "deleted_at" in _cols(model)),
        })
    return result


def coerce_value(model: Type[Any], fname: str, value: Any) -> Any:
    """Coerce a JSON value to the column's python type (enum/uuid/date/datetime/...)."""
    col = model.__table__.c[fname]
    if value is None:
        if not col.nullable:
            raise BulkActionError(f"'{fname}' cannot be null", 422)
        return None
    try:
        enum_cls = getattr(col.type, "enum_class", None)
        if enum_cls is not None:
            return enum_cls(value)
        try:
            py = col.type.python_type
        except NotImplementedError:
            return value
        if py is uuid.UUID:
            return value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))
        if py is datetime:
            if isinstance(value, datetime):
                return value
            return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if py is date:
            return value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
        if py is bool:
            if isinstance(value, bool):
                return value
            raise ValueError("expected boolean")
        if py is int:
            if isinstance(value, bool):
                raise ValueError("expected integer")
            return int(value)
        if py is Decimal:
            return Decimal(str(value))
        if py is str:
            return str(value)
    except (ValueError, TypeError) as exc:
        raise BulkActionError(f"Invalid value for '{fname}': {exc}", 422) from exc
    return value


@dataclass
class Plan:
    changes: Dict[str, Any]
    hard_delete: bool = False


def plan_changes(spec: ModelSpec, model: Type[Any], action: str, payload: Dict[str, Any]) -> Plan:
    """Translate an action into column changes (shared by every selected row)."""
    cols = _cols(model)
    payload = payload or {}
    if action not in ACTIONS:
        raise BulkActionError(f"Unknown action '{action}'", 422)
    if action not in supported_actions(spec, model):
        raise BulkActionError(f"Action '{action}' is not supported for {spec.key}", 422)

    if action == "delete":
        if "deleted_at" in cols:
            return Plan({"deleted_at": datetime.now(timezone.utc)})
        return Plan({}, hard_delete=True)
    if action == "restore":
        return Plan({"deleted_at": None})
    if action in ("archive", "unarchive"):
        flag = action == "archive"
        if "is_archived" in cols:
            return Plan({"is_archived": flag})
        return Plan({"status": coerce_value(model, "status", spec.archive_status if flag else spec.active_status)})
    if action == "move":
        allowed = [f for f in spec.move_fields if f in cols]
        fname = payload.get("field") or allowed[0]
        if fname not in allowed:
            raise BulkActionError(f"Cannot move {spec.key} by '{fname}'", 422)
        return Plan({fname: coerce_value(model, fname, payload.get("target_id"))})
    # update
    fields = {k: v for k, v in payload.items()}
    if not fields:
        raise BulkActionError("No fields supplied for update", 422)
    bad = [k for k in fields if k not in spec.update_fields or k not in cols]
    if bad:
        raise BulkActionError(f"Fields not updatable on {spec.key}: {', '.join(sorted(bad))}", 422)
    return Plan({k: coerce_value(model, k, v) for k, v in fields.items()})


# --------------------------------------------------------------------------- undo / redo
@dataclass
class Operation:
    id: str
    action: str
    model: str
    ids: List[uuid.UUID]
    payload: Dict[str, Any]
    before: Dict[uuid.UUID, Dict[str, Any]]
    undoable: bool
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    def describe(self) -> Dict[str, Any]:
        return {"operation_id": self.id, "action": self.action, "model": self.model,
                "count": len(self.ids), "created_at": self.created_at.isoformat()}


class HistoryStore:
    """Bounded per-user undo/redo stacks (in-process)."""

    def __init__(self, limit: int = HISTORY_LIMIT):
        self.limit = limit
        self._undo: Dict[uuid.UUID, Deque[Operation]] = {}
        self._redo: Dict[uuid.UUID, Deque[Operation]] = {}

    def _stack(self, table: Dict[uuid.UUID, Deque[Operation]], user_id: uuid.UUID) -> Deque[Operation]:
        return table.setdefault(user_id, deque(maxlen=self.limit))

    def push(self, user_id: uuid.UUID, op: Operation, clear_redo: bool = True) -> None:
        self._stack(self._undo, user_id).append(op)
        if clear_redo:
            self._stack(self._redo, user_id).clear()

    def pop_undo(self, user_id: uuid.UUID) -> Optional[Operation]:
        s = self._stack(self._undo, user_id)
        return s.pop() if s else None

    def push_redo(self, user_id: uuid.UUID, op: Operation) -> None:
        self._stack(self._redo, user_id).append(op)

    def pop_redo(self, user_id: uuid.UUID) -> Optional[Operation]:
        s = self._stack(self._redo, user_id)
        return s.pop() if s else None

    def invalidate_undo(self, user_id: uuid.UUID) -> None:
        self._stack(self._undo, user_id).clear()

    def state(self, user_id: uuid.UUID) -> Dict[str, Any]:
        u, r = self._stack(self._undo, user_id), self._stack(self._redo, user_id)
        return {"can_undo": bool(u), "can_redo": bool(r),
                "next_undo": u[-1].describe() if u else None,
                "next_redo": r[-1].describe() if r else None}


history = HistoryStore()


# --------------------------------------------------------------------------- execution
async def _fetch(db: AsyncSession, model: Type[Any], user_id: uuid.UUID, ids: Sequence[uuid.UUID],
                 deleted: Optional[bool]) -> Dict[uuid.UUID, Any]:
    stmt = select(model).where(model.id.in_(list(ids)), model.user_id == user_id)
    if "deleted_at" in _cols(model):
        if deleted is True:
            stmt = stmt.where(model.deleted_at.is_not(None))
        elif deleted is False:
            stmt = stmt.where(model.deleted_at.is_(None))
    rows = (await db.execute(stmt)).scalars().all()
    return {r.id: r for r in rows}


def _resolve(model_key: str) -> Tuple[ModelSpec, Type[Any]]:
    spec = REGISTRY.get(model_key)
    if spec is None:
        raise BulkActionError(f"Unknown model '{model_key}'", 422)
    model = load_model(spec)
    if model is None:
        raise BulkActionError(f"Bulk actions are not available for {model_key} yet", 501)
    return spec, model


def _dedupe(ids: Sequence[uuid.UUID]) -> List[uuid.UUID]:
    uniq = list(dict.fromkeys(ids))
    if not uniq:
        raise BulkActionError("No ids supplied", 422)
    if len(uniq) > MAX_IDS:
        raise BulkActionError(f"At most {MAX_IDS} items per request", 422)
    return uniq


async def _apply(db: AsyncSession, user_id: uuid.UUID, model_key: str, action: str,
                 ids: Sequence[uuid.UUID], payload: Dict[str, Any]) -> Tuple[Operation, List[Dict[str, str]]]:
    spec, model = _resolve(model_key)
    uniq = _dedupe(ids)
    plan = plan_changes(spec, model, action, payload)
    rows = await _fetch(db, model, user_id, uniq, deleted=True if action == "restore" else False)

    before: Dict[uuid.UUID, Dict[str, Any]] = {}
    for rid, row in rows.items():
        if plan.hard_delete:
            await db.delete(row)
            continue
        before[rid] = {f: getattr(row, f) for f in plan.changes}
        for f, v in plan.changes.items():
            setattr(row, f, v)
    await db.flush()

    failed = [{"id": str(i), "reason": "Not found"} for i in uniq if i not in rows]
    op = Operation(id=uuid.uuid4().hex, action=action, model=model_key, ids=list(rows.keys()),
                   payload=payload or {}, before=before, undoable=not plan.hard_delete)
    return op, failed


async def execute(db: AsyncSession, user_id: uuid.UUID, model_key: str, action: str,
                  ids: Sequence[uuid.UUID], payload: Optional[Dict[str, Any]] = None,
                  confirm: bool = False) -> Dict[str, Any]:
    if action in DESTRUCTIVE_ACTIONS and not confirm:
        raise BulkActionError("Destructive action requires confirm=true", 400)
    op, failed = await _apply(db, user_id, model_key, action, ids, payload or {})
    if op.ids:
        if op.undoable:
            history.push(user_id, op)
        else:  # irreversible: older snapshots could reference removed rows
            history.invalidate_undo(user_id)
    return _result(user_id, op, failed, requested=len(set(ids)))


async def undo(db: AsyncSession, user_id: uuid.UUID) -> Dict[str, Any]:
    op = history.pop_undo(user_id)
    if op is None:
        raise BulkActionError("Nothing to undo", 404)
    spec, model = _resolve(op.model)
    rows = await _fetch(db, model, user_id, op.ids, deleted=None)
    restored = []
    for rid, snap in op.before.items():
        row = rows.get(rid)
        if row is None:
            continue
        for f, v in snap.items():
            setattr(row, f, v)
        restored.append(rid)
    await db.flush()
    history.push_redo(user_id, op)
    reverted = Operation(op.id, f"undo:{op.action}", op.model, restored, op.payload, {}, False)
    failed = [{"id": str(i), "reason": "Not found"} for i in op.ids if i not in restored]
    return _result(user_id, reverted, failed, requested=len(op.ids))


async def redo(db: AsyncSession, user_id: uuid.UUID) -> Dict[str, Any]:
    op = history.pop_redo(user_id)
    if op is None:
        raise BulkActionError("Nothing to redo", 404)
    new_op, failed = await _apply(db, user_id, op.model, op.action, op.ids, op.payload)
    if new_op.ids:
        history.push(user_id, new_op, clear_redo=False)
    return _result(user_id, new_op, failed, requested=len(op.ids))


def _result(user_id: uuid.UUID, op: Operation, failed: List[Dict[str, str]], requested: int) -> Dict[str, Any]:
    return {
        "operation_id": op.id,
        "action": op.action,
        "model": op.model,
        "requested": requested,
        "succeeded": [str(i) for i in op.ids],
        "failed": failed,
        "undoable": op.undoable,
        **history.state(user_id),
    }


# Module logger (defined at import time; used for audit/diagnostic messages).
import logging  # noqa: E402

logger = logging.getLogger(__name__)
