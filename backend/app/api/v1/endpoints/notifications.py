"""Notification REST + WebSocket endpoints (/api/v1/notifications)."""
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from jose import JWTError, jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user_id
from app.core.config import settings
from app.core.database import get_db
from app.core.ws_manager import manager
from app.schemas.notification import (
    NotificationCreate,
    NotificationList,
    NotificationOut,
    PreferencesOut,
    PreferencesUpdate,
)
from app.services import notification_service as svc

router = APIRouter(prefix="/notifications", tags=["notifications"])
ws_router = APIRouter(tags=["websocket"])


def _env(data: Any) -> dict:
    return {
        "success": True,
        "data": data,
        "error": None,
        "meta": {"timestamp": datetime.now(timezone.utc).isoformat(), "version": "v1"},
    }


@router.get("")
async def list_notifications(
    unread_only: bool = False,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    rows, total, unread = await svc.list_notifications(db, user_id, unread_only, page, page_size)
    out = NotificationList(
        items=[NotificationOut.model_validate(r) for r in rows],
        total=total,
        unread=unread,
        page=page,
        page_size=page_size,
    )
    return _env(out.model_dump(mode="json"))


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_notification(
    payload: NotificationCreate,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    n = await svc.create_notification(db, user_id, payload)
    return _env(NotificationOut.model_validate(n).model_dump(mode="json"))


# NOTE: static paths must be declared before /{notification_id}
@router.get("/preferences")
async def get_preferences(
    db: AsyncSession = Depends(get_db), user_id: UUID = Depends(get_current_user_id)
) -> dict:
    pref = await svc.get_preferences(db, user_id)
    return _env(PreferencesOut.model_validate(pref).model_dump(mode="json"))


@router.put("/preferences")
@router.patch("/preferences")
async def update_preferences(
    payload: PreferencesUpdate,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    pref = await svc.update_preferences(db, user_id, payload)
    return _env(PreferencesOut.model_validate(pref).model_dump(mode="json"))


@router.post("/read-all")
async def read_all(db: AsyncSession = Depends(get_db), user_id: UUID = Depends(get_current_user_id)) -> dict:
    count = await svc.mark_all_read(db, user_id)
    return _env({"updated": count})


@router.post("/{notification_id}/read")
@router.patch("/{notification_id}/read")
async def read_one(
    notification_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    n = await svc.mark_read(db, user_id, notification_id)
    if n is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    return _env(NotificationOut.model_validate(n).model_dump(mode="json"))


@router.delete("/{notification_id}")
async def delete_one(
    notification_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    if not await svc.delete_notification(db, user_id, notification_id):
        raise HTTPException(status_code=404, detail="Notification not found")
    return _env({"id": str(notification_id), "deleted": True})


@ws_router.websocket("/ws/notifications")
async def notifications_ws(websocket: WebSocket, token: str = Query(...)) -> None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
        if payload.get("type") == "refresh":
            raise ValueError("refresh token")
        user_id = UUID(str(payload["sub"]))
    except (JWTError, KeyError, ValueError):
        await websocket.close(code=4401)
        return
    await manager.connect(user_id, websocket)
    await websocket.send_json({"event": "connected", "data": {"user_id": str(user_id)}})
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"event": "pong", "data": None})
    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(user_id, websocket)
