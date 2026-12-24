"""Journal entry model.

Foreign keys link an entry to its owner (users) and optionally to a task, event
or project. Links use ON DELETE SET NULL so removing a task/event never destroys
the journal text. Linked tables are referenced by name so this module does not
import (and therefore does not depend on load order of) the other models.
"""
import uuid
from datetime import date, datetime
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class JournalEntry(Base):
    __tablename__ = "journal_entries"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    entry_date: Mapped[date] = mapped_column(Date, nullable=False, server_default=func.current_date())
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, server_default="")  # Markdown
    mood: Mapped[Optional[int]] = mapped_column(SmallInteger, nullable=True)  # 1 (low) .. 5 (great)
    energy_level: Mapped[Optional[int]] = mapped_column(SmallInteger, nullable=True)  # 1 .. 5
    tags: Mapped[List[str]] = mapped_column(
        ARRAY(String(64)), nullable=False, server_default=text("'{}'::varchar[]")
    )
    is_pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    linked_task_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    linked_event_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("events.id", ondelete="SET NULL"), nullable=True
    )
    linked_project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_journal_user_date", "user_id", "entry_date"),
        Index("ix_journal_linked_task", "linked_task_id"),
        Index("ix_journal_linked_event", "linked_event_id"),
        Index("ix_journal_linked_project", "linked_project_id"),
        Index("ix_journal_tags", "tags", postgresql_using="gin"),
        Index(
            "ix_journal_fts",
            text("to_tsvector('english', coalesce(title,'') || ' ' || coalesce(content,''))"),
            postgresql_using="gin",
        ),
    )
