#!/usr/bin/env bash
# NEXUS developer bootstrap. Installs deps, starts local Postgres/Redis and runs migrations.
# Development seed data lives here ONLY; production bootstrap is scripts/seed_prod.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

log() { printf '\033[1;34m[setup]\033[0m %s\n' "$*"; }

if [ "${ENVIRONMENT:-development}" = "production" ]; then
  echo "Refusing to run dev setup with ENVIRONMENT=production. Use scripts/seed_prod.sh." >&2
  exit 1
fi

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  log "Created .env from .env.example (edit secrets before real use)"
fi

if command -v docker >/dev/null 2>&1; then
  log "Starting Postgres + Redis"
  docker compose up -d db redis || log "docker compose services db/redis not available; continuing"
fi

if [ -f backend/requirements.txt ]; then
  log "Installing backend dependencies"
  python3 -m pip install -r backend/requirements.txt
elif [ -f pyproject.toml ]; then
  python3 -m pip install -e .
fi

if [ -f frontend/package.json ]; then
  log "Installing frontend dependencies"
  (cd frontend && npm install)
fi

if [ -f alembic.ini ]; then
  log "Running migrations"
  alembic upgrade head
elif [ -f backend/alembic.ini ]; then
  (cd backend && alembic upgrade head)
fi

if [ "${SEED_DEV_DATA:-true}" = "true" ] && [ -n "${DEV_SEED_PASSWORD:-}" ]; then
  API="${NEXUS_API_URL:-http://localhost:8000}"
  log "Seeding dev user demo@nexus.local via $API (skipped if API is down)"
  curl -fsS -X POST "$API/api/v1/auth/register" -H 'Content-Type: application/json' \
    -d "{\"email\":\"demo@nexus.local\",\"password\":\"$DEV_SEED_PASSWORD\",\"full_name\":\"Demo User\",\"name\":\"Demo User\",\"timezone\":\"UTC\"}" \
    >/dev/null 2>&1 || log "Dev seed skipped (API not running or user exists)"
fi

log "Done. Backend: uvicorn app.main:app --reload (from backend/)  Frontend: cd frontend && npm run dev"
