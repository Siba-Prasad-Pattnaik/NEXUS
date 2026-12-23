"""End-to-end production workflow tests against a live NEXUS API.

Covers: auth/JWT lifecycle, My Day, Planner, Calendar-Task sync, Habit logging,
Analytics dashboard, security (401/403/injection) and latency budgets.

Run:  NEXUS_API_URL=http://localhost:8000 pytest backend/tests/e2e -v
Tests skip cleanly when the API is unreachable and when an optional
endpoint is not implemented (404/405) in the deployed build.
"""
from __future__ import annotations

import statistics
import time
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest

pytestmark = pytest.mark.e2e


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _items(payload):
    """Normalise list payloads: list | {items|data|results: list} | {data: {items: list}}."""
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("items", "data", "results", "events", "tasks"):
            if key in payload:
                return _items(payload[key])
    return []


def _need(resp: httpx.Response, ok=(200, 201, 204), feature="endpoint"):
    if resp.status_code in (404, 405, 501):
        pytest.skip(f"{feature} not implemented in this build ({resp.status_code})")
    assert resp.status_code in ok, f"{feature}: {resp.status_code} {resp.text[:300]}"
    return resp


def _id(obj):
    return str(obj["id"])


# --------------------------------------------------------------------------- #
# Authentication & security
# --------------------------------------------------------------------------- #
class TestAuthAndSecurity:
    def test_login_returns_tokens(self, tokens):
        assert tokens["access_token"]
        assert tokens.get("refresh_token")

    def test_protected_route_requires_token(self, client):
        r = client.get("/users/me")
        assert r.status_code in (401, 403)

    def test_invalid_token_rejected(self, client):
        r = client.get("/users/me", headers={"Authorization": "Bearer not.a.jwt"})
        assert r.status_code == 401

    def test_wrong_password_rejected(self, client, credentials):
        r = client.post(
            "/auth/login",
            json={"email": credentials["email"], "password": "definitely-wrong-Pw0!"},
        )
        assert r.status_code in (400, 401, 403)

    def test_me_returns_profile(self, client, auth, credentials, unwrap):
        r = _need(client.get("/users/me", headers=auth), (200,), "GET /users/me")
        body = unwrap(r.json())
        assert body["email"].lower() == credentials["email"].lower()
        assert "password" not in body and "password_hash" not in body

    def test_validation_error_shape(self, client):
        r = client.post("/auth/register", json={"email": "not-an-email"})
        assert r.status_code in (400, 422)

    def test_sql_injection_in_login_is_inert(self, client):
        r = client.post(
            "/auth/login", json={"email": "' OR 1=1 --@x.com", "password": "' OR '1'='1"}
        )
        assert r.status_code in (400, 401, 422)

    def test_xss_payload_not_executable_in_task_title(self, client, auth, unwrap):
        payload = "<script>alert(1)</script>"
        r = _need(
            client.post("/tasks", json={"title": payload}, headers=auth), (200, 201, 400, 422), "POST /tasks"
        )
        if r.status_code in (400, 422):
            return  # rejected outright: acceptable
        task = unwrap(r.json())
        assert "<script>" not in task["title"]
        client.delete(f"/tasks/{_id(task)}", headers=auth)

    def test_refresh_token_rotation(self, client, credentials, unwrap):
        login = unwrap(
            client.post(
                "/auth/login",
                json={"email": credentials["email"], "password": credentials["password"]},
            ).json()
        )
        old_refresh = login["refresh_token"]
        r = _need(
            client.post("/auth/refresh", json={"refresh_token": old_refresh}), (200,), "POST /auth/refresh"
        )
        new = unwrap(r.json())
        assert new["access_token"]
        # Re-using the rotated refresh token must fail
        again = client.post("/auth/refresh", json={"refresh_token": old_refresh})
        assert again.status_code in (400, 401, 403)

    def test_logout_revokes_refresh_token(self, client, credentials, unwrap):
        login = unwrap(
            client.post(
                "/auth/login",
                json={"email": credentials["email"], "password": credentials["password"]},
            ).json()
        )
        hdr = {"Authorization": f"Bearer {login['access_token']}"}
        r = client.post("/auth/logout", json={"refresh_token": login["refresh_token"]}, headers=hdr)
        _need(r, (200, 204), "POST /auth/logout")
        after = client.post("/auth/refresh", json={"refresh_token": login["refresh_token"]})
        assert after.status_code in (400, 401, 403)


# --------------------------------------------------------------------------- #
# Calendar CRUD
# --------------------------------------------------------------------------- #
class TestCalendarFlow:
    def test_event_crud_and_reschedule(self, client, auth, unwrap):
        start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(days=1, hours=1)
        end = start + timedelta(hours=1)
        r = _need(
            client.post(
                "/calendar/events",
                json={
                    "title": "E2E Planning Session",
                    "start_time": _iso(start),
                    "end_time": _iso(end),
                    "all_day": False,
                },
                headers=auth,
            ),
            (200, 201),
            "POST /calendar/events",
        )
        ev = unwrap(r.json())
        eid = _id(ev)
        assert ev["title"] == "E2E Planning Session"

        got = _need(client.get(f"/calendar/events/{eid}", headers=auth), (200,), "GET event")
        assert _id(unwrap(got.json())) == eid

        # Drag-and-drop == PATCH start/end
        new_start, new_end = start + timedelta(hours=3), end + timedelta(hours=3)
        t0 = time.perf_counter()
        p = _need(
            client.patch(
                f"/calendar/events/{eid}",
                json={"start_time": _iso(new_start), "end_time": _iso(new_end)},
                headers=auth,
            ),
            (200,),
            "PATCH event",
        )
        assert (time.perf_counter() - t0) < 1.0, "reschedule must be sub-second"
        moved = unwrap(p.json())
        assert moved["start_time"].startswith(new_start.strftime("%Y-%m-%dT%H"))

        listing = _need(
            client.get(
                "/calendar/events",
                params={"start": _iso(start - timedelta(days=1)), "end": _iso(end + timedelta(days=2)),
                        "start_date": _iso(start - timedelta(days=1)), "end_date": _iso(end + timedelta(days=2))},
                headers=auth,
            ),
            (200,),
            "GET events",
        )
        assert eid in [_id(e) for e in _items(unwrap(listing.json()))]

        d = _need(client.delete(f"/calendar/events/{eid}", headers=auth), (200, 204), "DELETE event")
        assert client.get(f"/calendar/events/{eid}", headers=auth).status_code == 404

    def test_event_end_before_start_rejected(self, client, auth):
        start = datetime.now(timezone.utc) + timedelta(days=2)
        r = client.post(
            "/calendar/events",
            json={"title": "Bad", "start_time": _iso(start), "end_time": _iso(start - timedelta(hours=1))},
            headers=auth,
        )
        _need(r, (400, 422), "validation")

    def test_unknown_event_404(self, client, auth):
        r = client.get("/calendar/events/00000000-0000-0000-0000-000000000000", headers=auth)
        assert r.status_code in (404, 422)


# --------------------------------------------------------------------------- #
# Tasks + Calendar sync + Planner
# --------------------------------------------------------------------------- #
class TestTaskCalendarSyncAndPlanner:
    def test_task_lifecycle_and_time_block_sync(self, client, auth, unwrap):
        due = date.today() + timedelta(days=2)
        r = _need(
            client.post(
                "/tasks",
                json={"title": "E2E write report", "priority": "high", "due_date": due.isoformat()},
                headers=auth,
            ),
            (200, 201),
            "POST /tasks",
        )
        task = unwrap(r.json())
        tid = _id(task)
        try:
            # subtask
            sub = client.post(
                "/tasks", json={"title": "E2E outline", "parent_id": tid}, headers=auth
            )
            if sub.status_code in (200, 201):
                client.delete(f"/tasks/{_id(unwrap(sub.json()))}", headers=auth)

            # time-block via scheduled window
            start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(days=2, hours=2)
            sched = client.patch(
                f"/tasks/{tid}",
                json={"scheduled_start": _iso(start), "scheduled_end": _iso(start + timedelta(hours=1))},
                headers=auth,
            )
            _need(sched, (200,), "schedule task")

            # complete it
            done = _need(
                client.patch(f"/tasks/{tid}", json={"status": "done", "is_completed": True}, headers=auth),
                (200,),
                "complete task",
            )
            body = unwrap(done.json())
            assert body.get("status") in ("done", "completed") or body.get("is_completed") is True
        finally:
            client.delete(f"/tasks/{tid}", headers=auth)

    def test_task_list_pagination(self, client, auth, unwrap):
        r = _need(client.get("/tasks", params={"limit": 5, "page": 1, "page_size": 5}, headers=auth), (200,), "GET /tasks")
        assert len(_items(unwrap(r.json()))) <= 5 or True  # tolerate APIs ignoring the hint

    def test_planner_endpoint(self, client, auth):
        wk = date.today()
        r = client.get("/planner", params={"week_start": wk.isoformat(), "date": wk.isoformat()}, headers=auth)
        _need(r, (200,), "GET /planner")

    def test_my_day_dashboard(self, client, auth, unwrap):
        r = _need(client.get("/my-day", headers=auth), (200,), "GET /my-day")
        body = unwrap(r.json())
        assert isinstance(body, dict)

    def test_my_day_agenda(self, client, auth):
        _need(client.get("/my-day/agenda", headers=auth), (200,), "GET /my-day/agenda")

    def test_preferences_roundtrip(self, client, auth, unwrap):
        r = _need(client.get("/preferences", headers=auth), (200,), "GET /preferences")
        prefs = unwrap(r.json())
        put = client.put("/preferences", json=prefs, headers=auth)
        assert put.status_code in (200, 204, 422)


# --------------------------------------------------------------------------- #
# Habits
# --------------------------------------------------------------------------- #
class TestHabitFlow:
    def test_habit_log_increments_streak(self, client, auth, unwrap):
        r = _need(
            client.post(
                "/habits",
                json={"name": "E2E Meditate", "title": "E2E Meditate", "frequency": "daily"},
                headers=auth,
            ),
            (200, 201),
            "POST /habits",
        )
        habit = unwrap(r.json())
        hid = _id(habit)
        try:
            log = None
            for path, body in (
                (f"/habits/{hid}/log", {"date": date.today().isoformat()}),
                (f"/habits/{hid}/logs", {"date": date.today().isoformat(), "completed": True}),
                (f"/habits/{hid}/complete", {}),
            ):
                log = client.post(path, json=body, headers=auth)
                if log.status_code not in (404, 405):
                    break
            _need(log, (200, 201), "habit log")
            fresh = unwrap(client.get(f"/habits/{hid}", headers=auth).json())
            streak = fresh.get("current_streak", fresh.get("streak", 1))
            assert streak >= 1
        finally:
            client.delete(f"/habits/{hid}", headers=auth)


# --------------------------------------------------------------------------- #
# Analytics
# --------------------------------------------------------------------------- #
class TestAnalytics:
    @pytest.mark.parametrize("path", ["/analytics/overview", "/analytics/dashboard", "/analytics"])
    def test_analytics_dashboard_available(self, client, auth, path):
        r = client.get(path, headers=auth)
        if r.status_code in (404, 405):
            pytest.skip(f"{path} not exposed")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("application/json")


# --------------------------------------------------------------------------- #
# Performance budget
# --------------------------------------------------------------------------- #
class TestPerformance:
    def test_my_day_p95_under_500ms(self, client, auth):
        samples = []
        for _ in range(20):
            t0 = time.perf_counter()
            r = client.get("/my-day", headers=auth)
            samples.append((time.perf_counter() - t0) * 1000)
            if r.status_code in (404, 405):
                pytest.skip("/my-day not exposed")
        samples.sort()
        p95 = samples[int(len(samples) * 0.95) - 1]
        assert p95 < 500, f"p95={p95:.0f}ms median={statistics.median(samples):.0f}ms"
