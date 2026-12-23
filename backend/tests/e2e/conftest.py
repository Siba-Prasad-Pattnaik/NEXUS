"""E2E fixtures: live-API httpx client. Skips the whole module when the API is unreachable.

Environment variables (no hardcoded credentials):
  NEXUS_API_URL        default http://localhost:8000
  NEXUS_E2E_EMAIL      optional existing user (otherwise a unique user is registered)
  NEXUS_E2E_PASSWORD   optional password for the above
"""
from __future__ import annotations

import os
import secrets
import uuid

import httpx
import pytest

API_URL = os.getenv("NEXUS_API_URL", "http://localhost:8000").rstrip("/")
API = f"{API_URL}/api/v1"


def _unwrap(payload):
    """Responses may be wrapped as {\"data\": ...}; return the inner value either way."""
    if isinstance(payload, dict) and "data" in payload and len(payload) <= 3:
        return payload["data"]
    return payload


@pytest.fixture(scope="session")
def unwrap():
    return _unwrap


@pytest.fixture(scope="session")
def api_available() -> bool:
    try:
        r = httpx.get(f"{API_URL}/health", timeout=3)
        if r.status_code >= 500:
            r = httpx.get(f"{API_URL}/docs", timeout=3)
        return r.status_code < 500
    except httpx.HTTPError:
        return False


@pytest.fixture(scope="session")
def client(api_available):
    if not api_available:
        pytest.skip(f"NEXUS API not reachable at {API_URL}")
    with httpx.Client(base_url=API, timeout=15) as c:
        yield c


@pytest.fixture(scope="session")
def credentials():
    email = os.getenv("NEXUS_E2E_EMAIL")
    password = os.getenv("NEXUS_E2E_PASSWORD")
    if email and password:
        return {"email": email, "password": password, "registered": False}
    return {
        "email": f"e2e_{uuid.uuid4().hex[:10]}@example.com",
        # generated at runtime, never committed
        "password": "Aa1!" + secrets.token_urlsafe(12),
        "registered": True,
    }


@pytest.fixture(scope="session")
def tokens(client, credentials):
    if credentials["registered"]:
        r = client.post(
            "/auth/register",
            json={
                "email": credentials["email"],
                "password": credentials["password"],
                "full_name": "E2E Tester",
                "name": "E2E Tester",
                "timezone": "UTC",
            },
        )
        assert r.status_code in (200, 201), f"register failed: {r.status_code} {r.text}"
    r = client.post(
        "/auth/login",
        json={"email": credentials["email"], "password": credentials["password"]},
    )
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    body = _unwrap(r.json())
    assert "access_token" in body, body
    return body


@pytest.fixture(scope="session")
def auth(tokens):
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def pytest_configure(config):
    config.addinivalue_line("markers", "e2e: live-API end-to-end workflow tests")
