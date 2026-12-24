"""Celery tasks."""
import asyncio
import logging

from app.workers.celery_app import celery_app
from app.workers.schedulers.reminder_checker import run_reminder_check

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.tasks.check_reminders")
def check_reminders() -> int:
    created = asyncio.run(run_reminder_check())
    logger.info("reminder check created %d notifications", created)
    return created
