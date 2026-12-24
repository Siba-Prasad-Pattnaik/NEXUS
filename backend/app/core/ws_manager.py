"""In-process WebSocket connection manager (per-user fan-out)."""
import asyncio
import logging
from collections import defaultdict
from typing import Any, DefaultDict, Set
from uuid import UUID

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class ConnectionManager:
    def __init__(self) -> None:
        self._conns: DefaultDict[UUID, Set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, user_id: UUID, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._conns[user_id].add(ws)

    async def disconnect(self, user_id: UUID, ws: WebSocket) -> None:
        async with self._lock:
            self._conns[user_id].discard(ws)
            if not self._conns[user_id]:
                self._conns.pop(user_id, None)

    def connection_count(self, user_id: UUID | None = None) -> int:
        if user_id is not None:
            return len(self._conns.get(user_id, ()))
        return sum(len(v) for v in self._conns.values())

    async def send_to_user(self, user_id: UUID, message: dict[str, Any]) -> int:
        sent = 0
        for ws in list(self._conns.get(user_id, ())):
            try:
                await ws.send_json(message)
                sent += 1
            except Exception:  # dead socket
                logger.debug("dropping dead websocket for %s", user_id)
                await self.disconnect(user_id, ws)
        return sent


manager = ConnectionManager()
