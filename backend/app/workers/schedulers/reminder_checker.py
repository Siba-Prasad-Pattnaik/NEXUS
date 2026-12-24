"""Periodic reminder evaluation: turns due task reminders into notifications."""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.models.notification import Notification
from app.schemas.notification import NotificationCreate
from app.services import notification_service as svc

logger = logging.getLogger(__name__)

_DUE_SQL = text(
    """
    SELECT t.id AS task_id, t.user_id AS user_id, t.title AS title, t.due_date AS due_date
    FROM tasks t
    WHERE t.deleted_at IS NULL AND t.due_date IS NOT NULL
      AND t.due_date BETWEEN :now AND :horizon
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.entity_id = t.id AND n.type = 'task.reminder' AND n.user_id = t.user_id
      )
    LIMIT 500
    """
)


async def evaluate_reminders(db: AsyncSession, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    horizon = now + timedelta(minutes=60)
    try:
        rows = (await db.execute(_DUE_SQL, {"now": now, "horizon": horizon})).mappings().all()
    except Exception as exc:
        logger.warning("reminder query skipped: %s", exc)
        return 0
    created = 0
    for r in rows:
        pref = await svc.get_preferences(db, r["user_id"])
        if not pref.reminders_enabled:
            continue
        await svc.create_notification(
            db,
            r["user_id"],
            NotificationCreate(
                type="task.reminder",
                title=f"Reminder: {r['title']}",
                body=f"Due {r['due_date']}",
                entity_type="task",
                entity_id=r["task_id"],
            ),
        )
        created += 1
    return created


async def run_reminder_check() -> int:
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            count = await evaluate_reminders(db)
            await db.commit()
            return count
    finally:
        await engine.dispose()
