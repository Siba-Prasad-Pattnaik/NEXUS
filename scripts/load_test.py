#!/usr/bin/env python3
"""NEXUS load test: simulated concurrent users hitting CRUD + calendar reschedule endpoints.

Thresholds (override via CLI/env):
  calendar reschedule (drag-drop PATCH) p95 < 100 ms   --drag-ms / NEXUS_DRAG_MS
  CRUD operations p95 < 1000 ms                        --crud-ms / NEXUS_CRUD_MS
  error rate < 1 %

Usage: python scripts/load_test.py --users 10 --iterations 20
Exit code 1 when a threshold is violated; 0 otherwise (also 0 with a notice if API is unreachable and --allow-skip).
Credentials: unique users are registered per run; no secrets are committed.
"""
from __future__ import annotations

import argparse
import asyncio
import os
import secrets
import statistics
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def unwrap(body):
    return body["data"] if isinstance(body, dict) and "data" in body and len(body) <= 3 else body


def p95(samples: list[float]) -> float:
    if not samples:
        return 0.0
    s = sorted(samples)
    return s[max(0, int(len(s) * 0.95) - 1)]


class Stats:
    def __init__(self) -> None:
        self.lat: dict[str, list[float]] = {}
        self.errors = 0
        self.total = 0

    async def timed(self, name: str, coro):
        t0 = time.perf_counter()
        try:
            r = await coro
            ok = r.status_code < 400
        except httpx.HTTPError:
            r, ok = None, False
        self.lat.setdefault(name, []).append((time.perf_counter() - t0) * 1000)
        self.total += 1
        if not ok:
            self.errors += 1
        return r


async def user_session(base: str, iterations: int, stats: Stats, sem: asyncio.Semaphore) -> None:
    email = f"load_{uuid.uuid4().hex[:10]}@example.com"
    password = "Aa1!" + secrets.token_urlsafe(12)
    async with sem, httpx.AsyncClient(base_url=base, timeout=20) as c:
        await c.post("/auth/register", json={"email": email, "password": password, "full_name": "Load User",
                                             "name": "Load User", "timezone": "UTC"})
        r = await c.post("/auth/login", json={"email": email, "password": password})
        if r.status_code != 200:
            stats.errors += 1
            stats.total += 1
            return
        hdr = {"Authorization": f"Bearer {unwrap(r.json())['access_token']}"}
        start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(days=1)
        for i in range(iterations):
            s = start + timedelta(minutes=30 * i)
            created = await stats.timed("event_create", c.post(
                "/calendar/events", headers=hdr,
                json={"title": f"load {i}", "start_time": iso(s), "end_time": iso(s + timedelta(minutes=30))}))
            if created is None or created.status_code >= 400:
                continue
            eid = unwrap(created.json())["id"]
            await stats.timed("calendar_drag", c.patch(
                f"/calendar/events/{eid}", headers=hdr,
                json={"start_time": iso(s + timedelta(hours=1)), "end_time": iso(s + timedelta(hours=1, minutes=30))}))
            await stats.timed("event_list", c.get(
                "/calendar/events", headers=hdr,
                params={"start": iso(start), "end": iso(start + timedelta(days=3)),
                        "start_date": iso(start), "end_date": iso(start + timedelta(days=3))}))
            await stats.timed("my_day", c.get("/my-day", headers=hdr))
            await stats.timed("event_delete", c.delete(f"/calendar/events/{eid}", headers=hdr))


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default=os.getenv("NEXUS_API_URL", "http://localhost:8000"))
    ap.add_argument("--users", type=int, default=10)
    ap.add_argument("--iterations", type=int, default=20)
    ap.add_argument("--drag-ms", type=float, default=float(os.getenv("NEXUS_DRAG_MS", "100")))
    ap.add_argument("--crud-ms", type=float, default=float(os.getenv("NEXUS_CRUD_MS", "1000")))
    ap.add_argument("--allow-skip", action="store_true", help="exit 0 if API unreachable")
    a = ap.parse_args()

    base = a.url.rstrip("/") + "/api/v1"
    try:
        httpx.get(a.url.rstrip("/") + "/health", timeout=5)
    except httpx.HTTPError as exc:
        print(f"API unreachable at {a.url}: {exc}")
        return 0 if a.allow_skip else 1

    stats = Stats()
    sem = asyncio.Semaphore(a.users)
    t0 = time.perf_counter()
    await asyncio.gather(*(user_session(base, a.iterations, stats, sem) for _ in range(a.users)))
    elapsed = time.perf_counter() - t0

    print(f"\n{a.users} users x {a.iterations} iterations, {stats.total} requests in {elapsed:.1f}s "
          f"({stats.total / max(elapsed, 1e-9):.0f} req/s)")
    print(f"{'operation':<16}{'n':>6}{'median':>10}{'p95':>10}{'max':>10}  (ms)")
    failed = []
    for name, lat in sorted(stats.lat.items()):
        limit = a.drag_ms if name == "calendar_drag" else a.crud_ms
        v = p95(lat)
        flag = "" if v < limit else f"  <-- exceeds {limit:.0f}ms"
        if flag:
            failed.append(name)
        print(f"{name:<16}{len(lat):>6}{statistics.median(lat):>10.1f}{v:>10.1f}{max(lat):>10.1f}{flag}")

    err_rate = stats.errors / max(stats.total, 1)
    print(f"error rate: {err_rate:.2%}")
    if err_rate >= 0.01:
        failed.append("error_rate")
    if failed:
        print(f"FAILED thresholds: {', '.join(failed)}")
        return 1
    print("All performance thresholds met")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
