"""Aggregate v1 API router. Optional routers are skipped if they fail to import."""
import importlib
import logging

from fastapi import APIRouter

logger = logging.getLogger(__name__)

api_router = APIRouter()
ws_router = APIRouter()

for _name in ("notifications", "goals", "journal", "bulk"):
    try:
        _mod = importlib.import_module(f"app.api.v1.endpoints.{_name}")
        api_router.include_router(_mod.router)
        if hasattr(_mod, "ws_router"):
            ws_router.include_router(_mod.ws_router)
    except Exception as exc:  # pragma: no cover
        logger.warning("router %s not loaded: %s", _name, exc)
