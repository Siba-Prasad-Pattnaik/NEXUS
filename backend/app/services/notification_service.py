"""Notification business logic: create+broadcast, list, read, preferences."""
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ws_manager import manager
from app.models.notification import Notification, NotificationPreference
from app.schemas.notification import NotificationCreate, NotificationOut, PreferencesUpdate


async def get_preferences(db: AsyncSession, user_id: UUID) -> NotificationPreference:
    pref = (
        await db.execute(select(NotificationPreference).where(NotificationPreference.user_id == user_id))
    ).scalar_one_or_none()
    if pref is None:
        pref = NotificationPreference(
            user_id=user_id,
            email_enabled=True,
            push_enabled=True,
            reminders_enabled=True,
            default_reminder_minutes=15,
        )
        db.add(pref)
        await db.flush()
        await db.refresh(pref)
    return pref


async def update_preferences(db: AsyncSession, user_id: UUID, data: PreferencesUpdate) -> NotificationPreference:
    pref = await get_preferences(db, user_id)
    for key, value in data.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(pref, key, value)
    await db.flush()
    await db.refresh(pref)
    return pref


async def create_notification(db: AsyncSession, user_id: UUID, data: NotificationCreate, broadcast: bool = True) -> Notification:
    n = Notification(user_id=user_id, **data.model_dump())
    db.add(n)
    await db.flush()
    await db.refresh(n)
    if broadcast:
        pref = await get_preferences(db, user_id)
        if pref.push_enabled:
            await manager.send_to_user(
                user_id,
                {"event": "notification.created", "data": NotificationOut.model_validate(n).model_dump(mode="json")},
            )
    return n


async def publish_entity_event(
    db: AsyncSession, user_id: UUID, entity_type: str, entity_id: UUID, action: str, title: str, body: Optional[str] = None
) -> Notification:
    """Helper for task/calendar services: notify user of an entity change in real time."""
    return await create_notification(
        db,
        user_id,
        NotificationCreate(
            type=f"{entity_type}.{action}", title=title, body=body, entity_type=entity_type, entity_id=entity_id
        ),
    )


async def list_notifications(
    db: AsyncSession, user_id: UUID, unread_only: bool, page: int, page_size: int
) -> tuple[list[Notification], int, int]:
    base = select(Notification).where(Notification.user_id == user_id)
    if unread_only:
        base = base.where(Notification.is_read.is_(False))
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    unread = (
        await db.execute(
            select(func.count()).where(Notification.user_id == user_id, Notification.is_read.is_(False))
        )
    ).scalar_one()
    rows = (
        await db.execute(
            base.order_by(Notification.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
        )
    ).scalars().all()
    return list(rows), total, unread


async def mark_read(db: AsyncSession, user_id: UUID, notification_id: UUID) -> Optional[Notification]:
    n = (
        await db.execute(select(Notification).where(Notification.id == notification_id, Notification.user_id == user_id))
    ).scalar_one_or_none()
    if n is None:
        return None
    if not n.is_read:
        n.is_read = True
        n.read_at = datetime.now(timezone.utc)
        await db.flush()
        await db.refresh(n)
    return n


async def mark_all_read(db: AsyncSession, user_id: UUID) -> int:
    res = await db.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        .values(is_read=True, read_at=datetime.now(timezone.utc))
    )
    return res.rowcount or 0


async def delete_notification(db: AsyncSession, user_id: UUID, notification_id: UUID) -> bool:
    n = (
        await db.execute(select(Notification).where(Notification.id == notification_id, Notification.user_id == user_id))
    ).scalar_one_or_none()
    if n is None:
        return False
    await db.delete(n)
    await db.flush()
    return True
