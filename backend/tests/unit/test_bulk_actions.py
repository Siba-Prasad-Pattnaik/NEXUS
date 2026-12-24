"""Unit tests for the pure helpers of app.services.bulk_actions."""
import asyncio
import uuid
from datetime import date, datetime
from typing import Optional

import pytest
from sqlalchemy import Boolean, Date, DateTime, ForeignKey, String, Uuid
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.services import bulk_actions as ba


class _Base(DeclarativeBase):
    pass


class Item(_Base):
    __tablename__ = "items"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    project_id: Mapped[Optional[uuid.UUID]] = mapped_column(Uuid, nullable=True)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)


class Plain(_Base):
    """No deleted_at / is_archived / status -> hard delete only."""
    __tablename__ = "plain"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)


SPEC = ba.ModelSpec("tasks", "x", "Item", "Items", ("title", "project_id", "due_date"), ("project_id",))
PLAIN_SPEC = ba.ModelSpec("habits", "x", "Plain", "Plain", ("name",))


def test_supported_actions_follow_columns():
    assert ba.supported_actions(SPEC, Item) == ["delete", "restore", "archive", "unarchive", "move", "update"] or \
        set(ba.supported_actions(SPEC, Item)) == {"delete", "update", "restore", "archive", "unarchive", "move"}
    assert ba.supported_actions(PLAIN_SPEC, Plain) == ["delete", "update"]


def test_delete_is_soft_when_deleted_at_exists_else_hard():
    assert "deleted_at" in ba.plan_changes(SPEC, Item, "delete", {}).changes
    assert not ba.plan_changes(SPEC, Item, "delete", {}).hard_delete
    plan = ba.plan_changes(PLAIN_SPEC, Plain, "delete", {})
    assert plan.hard_delete and plan.changes == {}


def test_archive_and_restore():
    assert ba.plan_changes(SPEC, Item, "archive", {}).changes == {"is_archived": True}
    assert ba.plan_changes(SPEC, Item, "unarchive", {}).changes == {"is_archived": False}
    assert ba.plan_changes(SPEC, Item, "restore", {}).changes == {"deleted_at": None}


def test_move_coerces_uuid_and_allows_null():
    target = uuid.uuid4()
    assert ba.plan_changes(SPEC, Item, "move", {"target_id": str(target)}).changes == {"project_id": target}
    assert ba.plan_changes(SPEC, Item, "move", {"target_id": None}).changes == {"project_id": None}


def test_update_validates_fields_and_types():
    plan = ba.plan_changes(SPEC, Item, "update", {"title": "New", "due_date": "2030-01-02"})
    assert plan.changes == {"title": "New", "due_date": date(2030, 1, 2)}
    with pytest.raises(ba.BulkActionError) as e:
        ba.plan_changes(SPEC, Item, "update", {"user_id": str(uuid.uuid4())})
    assert e.value.status_code == 422
    with pytest.raises(ba.BulkActionError):
        ba.plan_changes(SPEC, Item, "update", {})
    with pytest.raises(ba.BulkActionError):
        ba.plan_changes(SPEC, Item, "update", {"title": None})  # not nullable
    with pytest.raises(ba.BulkActionError):
        ba.plan_changes(SPEC, Item, "update", {"due_date": "not-a-date"})


def test_unsupported_action_rejected():
    with pytest.raises(ba.BulkActionError):
        ba.plan_changes(PLAIN_SPEC, Plain, "archive", {})
    with pytest.raises(ba.BulkActionError):
        ba.plan_changes(SPEC, Item, "explode", {})


def test_dedupe_limits():
    a = uuid.uuid4()
    assert ba._dedupe([a, a]) == [a]
    with pytest.raises(ba.BulkActionError):
        ba._dedupe([])
    with pytest.raises(ba.BulkActionError):
        ba._dedupe([uuid.uuid4() for _ in range(ba.MAX_IDS + 1)])


def test_history_store_undo_redo_flow():
    store = ba.HistoryStore(limit=2)
    u = uuid.uuid4()

    def op(n):
        return ba.Operation(str(n), "archive", "tasks", [uuid.uuid4()], {}, {}, True)

    assert store.state(u)["can_undo"] is False
    store.push(u, op(1))
    store.push(u, op(2))
    store.push(u, op(3))  # bounded -> op1 dropped
    assert store.state(u)["next_undo"]["operation_id"] == "3"
    popped = store.pop_undo(u)
    store.push_redo(u, popped)
    assert store.state(u)["can_redo"] is True
    store.push(u, op(4))  # new action clears redo
    assert store.state(u)["can_redo"] is False
    store.invalidate_undo(u)
    assert store.pop_undo(u) is None


def test_history_is_per_user():
    store = ba.HistoryStore()
    a, b = uuid.uuid4(), uuid.uuid4()
    store.push(a, ba.Operation("1", "archive", "tasks", [], {}, {}, True))
    assert store.state(a)["can_undo"] and not store.state(b)["can_undo"]


def test_destructive_requires_confirm():
    with pytest.raises(ba.BulkActionError) as e:
        asyncio.run(ba.execute(None, uuid.uuid4(), "tasks", "delete", [uuid.uuid4()], {}, confirm=False))
    assert e.value.status_code == 400


def test_capabilities_lists_every_model():
    keys = {c["model"] for c in ba.capabilities()}
    assert keys == set(ba.REGISTRY)
