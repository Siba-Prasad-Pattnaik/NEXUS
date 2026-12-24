"""Journal CRUD + search/filter endpoints (/api/v1/journal)."""
from datetime import date, datetime, timedelta, timezone
from typing import Any, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import Select, and_, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user_id
from app.core.database import get_db
from app.models.journal import JournalEntry
from app.schemas.journal import (
    JournalEntryCreate,
    JournalEntryList,
    JournalEntryOut,
    JournalEntryUpdate,
    JournalStats,
)

router = APIRouter(prefix="/journal", tags=["journal"])


def envelope(data: Any) -> dict:
    return {
        "success": True,
        "data": data,
        "error": None,
        "meta": {"timestamp": datetime.now(timezone.utc).isoformat(), "version": "v1"},
    }


def _base_query(user_id: UUID) -> Select:
    return select(JournalEntry).where(JournalEntry.user_id == user_id, JournalEntry.deleted_at.is_(None))


async def _get_owned(db: AsyncSession, user_id: UUID, entry_id: UUID) -> JournalEntry:
    entry = (await db.execute(_base_query(user_id).where(JournalEntry.id == entry_id))).scalar_one_or_none()
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Journal entry not found")
    return entry


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_entry(
    payload: JournalEntryCreate,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    data = payload.model_dump()
    if data.get("entry_date") is None:
        data["entry_date"] = date.today()
    entry = JournalEntry(user_id=user_id, **data)
    db.add(entry)
    await db.flush()
    await db.refresh(entry)
    return envelope(JournalEntryOut.model_validate(entry).model_dump(mode="json"))


@router.get("")
async def list_entries(
    q: Optional[str] = Query(None, description="Full-text / substring search over title, content and tags"),
    tag: Optional[List[str]] = Query(None, description="Entries having ALL of these tags"),
    mood: Optional[int] = Query(None, ge=1, le=5),
    min_mood: Optional[int] = Query(None, ge=1, le=5),
    max_mood: Optional[int] = Query(None, ge=1, le=5),
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    is_pinned: Optional[bool] = None,
    linked_task_id: Optional[UUID] = None,
    linked_event_id: Optional[UUID] = None,
    linked_project_id: Optional[UUID] = None,
    sort: str = Query("newest", pattern="^(newest|oldest|mood)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    conds = []
    if q and q.strip():
        term = q.strip()
        like = f"%{term}%"
        ts = func.to_tsvector("english", func.coalesce(JournalEntry.title, "") + " " + func.coalesce(JournalEntry.content, ""))
        conds.append(
            or_(
                ts.op("@@")(func.plainto_tsquery("english", term)),
                JournalEntry.title.ilike(like),
                JournalEntry.content.ilike(like),
                JournalEntry.tags.contains([term.lower()]),
            )
        )
    if tag:
        conds.append(JournalEntry.tags.contains([t.strip().lower() for t in tag if t.strip()]))
    if mood is not None:
        conds.append(JournalEntry.mood == mood)
    if min_mood is not None:
        conds.append(JournalEntry.mood >= min_mood)
    if max_mood is not None:
        conds.append(JournalEntry.mood <= max_mood)
    if start_date:
        conds.append(JournalEntry.entry_date >= start_date)
    if end_date:
        conds.append(JournalEntry.entry_date <= end_date)
    if is_pinned is not None:
        conds.append(JournalEntry.is_pinned == is_pinned)
    if linked_task_id:
        conds.append(JournalEntry.linked_task_id == linked_task_id)
    if linked_event_id:
        conds.append(JournalEntry.linked_event_id == linked_event_id)
    if linked_project_id:
        conds.append(JournalEntry.linked_project_id == linked_project_id)

    stmt = _base_query(user_id).where(and_(*conds)) if conds else _base_query(user_id)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()

    if sort == "oldest":
        order = [JournalEntry.entry_date.asc(), JournalEntry.created_at.asc()]
    elif sort == "mood":
        order = [desc(JournalEntry.mood).nulls_last(), JournalEntry.entry_date.desc()]
    else:
        order = [JournalEntry.is_pinned.desc(), JournalEntry.entry_date.desc(), JournalEntry.created_at.desc()]
    rows = (
        await db.execute(stmt.order_by(*order).offset((page - 1) * page_size).limit(page_size))
    ).scalars().all()

    result = JournalEntryList(
        items=[JournalEntryOut.model_validate(r) for r in rows], total=total, page=page, page_size=page_size
    )
    return envelope(result.model_dump(mode="json"))


@router.get("/stats")
async def journal_stats(
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    base = _base_query(user_id).subquery()
    total, avg_mood, avg_energy = (
        await db.execute(select(func.count(), func.avg(base.c.mood), func.avg(base.c.energy_level)))
    ).one()
    since = date.today() - timedelta(days=30)
    last30 = (
        await db.execute(select(func.count()).select_from(base).where(base.c.entry_date >= since))
    ).scalar_one()
    days = {
        d for (d,) in (await db.execute(select(base.c.entry_date).distinct().order_by(base.c.entry_date.desc()))).all()
    }
    streak, cursor = 0, date.today()
    if cursor not in days:
        cursor -= timedelta(days=1)
    while cursor in days:
        streak += 1
        cursor -= timedelta(days=1)
    stats = JournalStats(
        total_entries=total,
        average_mood=round(float(avg_mood), 2) if avg_mood is not None else None,
        average_energy=round(float(avg_energy), 2) if avg_energy is not None else None,
        current_streak_days=streak,
        entries_last_30_days=last30,
    )
    return envelope(stats.model_dump(mode="json"))


@router.get("/{entry_id}")
async def get_entry(
    entry_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    entry = await _get_owned(db, user_id, entry_id)
    return envelope(JournalEntryOut.model_validate(entry).model_dump(mode="json"))


@router.patch("/{entry_id}")
async def update_entry(
    entry_id: UUID,
    payload: JournalEntryUpdate,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    entry = await _get_owned(db, user_id, entry_id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is None and key in {"title", "content", "tags", "is_pinned", "entry_date"}:
            continue  # non-nullable columns
        setattr(entry, key, value)
    await db.flush()
    await db.refresh(entry)
    return envelope(JournalEntryOut.model_validate(entry).model_dump(mode="json"))


@router.delete("/{entry_id}")
async def delete_entry(
    entry_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    entry = await _get_owned(db, user_id, entry_id)
    entry.deleted_at = datetime.now(timezone.utc)  # soft delete
    await db.flush()
    return envelope({"id": str(entry_id), "deleted": True})
