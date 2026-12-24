"""Shared SQLAlchemy 2.0 declarative base (created only if no peer module provides one)."""
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass
