"""Unified bulk-action endpoints (/api/v1/bulk)."""
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user_id
from app.core.database import get_db
from app.schemas.bulk import BulkHistoryState, BulkRequest, BulkResult
from app.services import bulk_actions
from app.services.bulk_actions import BulkActionError

router = APIRouter(prefix="/bulk", tags=["bulk"])


def _envelope(data: Any) -> dict:
    return {
        "success": True,
        "data": data,
        "error": None,
        "meta": {"timestamp": datetime.now(timezone.utc).isoformat(), "version": "v1"},
    }


def _http(exc: BulkActionError) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/capabilities")
async def get_capabilities(user_id: UUID = Depends(get_current_user_id)) -> dict:
    """Which models/actions are available for bulk operations."""
    return _envelope(bulk_actions.capabilities())


@router.get("/history")
async def get_history(user_id: UUID = Depends(get_current_user_id)) -> dict:
    return _envelope(BulkHistoryState(**bulk_actions.history.state(user_id)).model_dump(mode="json"))


@router.post("")
async def run_bulk(
    body: BulkRequest,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    try:
        result = await bulk_actions.execute(
            db, user_id, body.model.value, body.action.value, body.ids, body.payload, body.confirm
        )
    except BulkActionError as exc:
        raise _http(exc)
    return _envelope(BulkResult(**result).model_dump(mode="json"))


@router.post("/undo")
async def undo_bulk(
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    try:
        result = await bulk_actions.undo(db, user_id)
    except BulkActionError as exc:
        raise _http(exc)
    return _envelope(BulkResult(**result).model_dump(mode="json"))


@router.post("/redo")
async def redo_bulk(
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    try:
        result = await bulk_actions.redo(db, user_id)
    except BulkActionError as exc:
        raise _http(exc)
    return _envelope(BulkResult(**result).model_dump(mode="json"))
