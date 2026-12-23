#!/usr/bin/env bash
# NEXUS production bootstrap: apply migrations and optionally create the first admin account.
# Contains NO demo data. All credentials come from the environment.
#
# Required for admin bootstrap (optional step):
#   NEXUS_API_URL, ADMIN_EMAIL, ADMIN_PASSWORD
set -euo pipefail

log() { printf '[seed_prod] %s\n' "$*"; }

if [ "${ENVIRONMENT:-production}" = "development" ]; then
  echo "seed_prod.sh must not run against a development environment" >&2
  exit 1
fi

COMPOSE="${COMPOSE_CMD:-docker compose --env-file .env.prod -f docker-compose.prod.yml}"

log "Applying database migrations"
if [ "${RUN_MIGRATIONS_IN_CONTAINER:-true}" = "true" ]; then
  # shellcheck disable=SC2086
  $COMPOSE exec -T backend alembic upgrade head
else
  alembic upgrade head
fi

if [ -n "${ADMIN_EMAIL:-}" ] && [ -n "${ADMIN_PASSWORD:-}" ]; then
  API="${NEXUS_API_URL:?NEXUS_API_URL required for admin bootstrap}"
  log "Bootstrapping admin account ${ADMIN_EMAIL}"
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/api/v1/auth/register" \
    -H 'Content-Type: application/json' \
    -d "$(printf '{"email":"%s","password":"%s","full_name":"Administrator","name":"Administrator","timezone":"UTC"}' "$ADMIN_EMAIL" "$ADMIN_PASSWORD")")
  case "$code" in
    200|201) log "Admin created" ;;
    400|409|422) log "Admin already exists or rejected (HTTP $code); continuing" ;;
    *) echo "Admin bootstrap failed (HTTP $code)" >&2; exit 1 ;;
  esac
else
  log "ADMIN_EMAIL/ADMIN_PASSWORD not set; skipping admin bootstrap"
fi

log "Production seed complete"
