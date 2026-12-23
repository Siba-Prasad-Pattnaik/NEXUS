#!/usr/bin/env bash
# NEXUS development environment bootstrap.
# Usage: ./scripts/setup_dev.sh   (run from anywhere)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Setting up NEXUS development environment..."

if ! command -v docker >/dev/null 2>&1; then
    echo "ERROR: Docker is not installed." >&2
    exit 1
fi

if docker compose version >/dev/null 2>&1; then
    DC=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
    DC=(docker-compose)
else
    echo "ERROR: Docker Compose is not installed." >&2
    exit 1
fi

rand_hex() {
    if command -v openssl >/dev/null 2>&1; then
        openssl rand -hex "$1"
    else
        python3 -c "import secrets,sys; print(secrets.token_hex(int(sys.argv[1])))" "$1"
    fi
}

set_env() {
    # set_env KEY VALUE : replace KEY=... line in .env (portable, no sed -i)
    python3 - "$1" "$2" <<'PY'
import pathlib, sys
key, value = sys.argv[1], sys.argv[2]
p = pathlib.Path(".env")
lines = p.read_text().splitlines()
out, done = [], False
for line in lines:
    if line.startswith(key + "="):
        out.append(f"{key}={value}")
        done = True
    else:
        out.append(line)
if not done:
    out.append(f"{key}={value}")
p.write_text("\n".join(out) + "\n")
PY
}

if [ ! -f .env ]; then
    echo "Creating .env from .env.example with generated secrets..."
    cp .env.example .env
    set_env APP_SECRET_KEY "$(rand_hex 32)"
    set_env JWT_SECRET_KEY "$(rand_hex 32)"
    set_env POSTGRES_PASSWORD "$(rand_hex 16)"
else
    echo ".env already exists; keeping it."
fi

echo "Building images..."
"${DC[@]}" build

echo "Starting services (migrations run in the backend entrypoint)..."
"${DC[@]}" up -d

HTTP_PORT="$(grep -E '^HTTP_PORT=' .env | cut -d= -f2 || true)"
HTTP_PORT="${HTTP_PORT:-8080}"

echo "Waiting for stack to become healthy (http://localhost:${HTTP_PORT}/health)..."
ok=0
for _ in $(seq 1 60); do
    if curl -fsS "http://localhost:${HTTP_PORT}/health" >/dev/null 2>&1; then
        ok=1
        break
    fi
    sleep 3
done

if [ "$ok" -ne 1 ]; then
    echo "ERROR: backend did not become healthy. Recent logs:" >&2
    "${DC[@]}" logs --tail=50 backend >&2 || true
    exit 1
fi

# Optional seed: only runs if the backend ships a seed module.
if "${DC[@]}" exec -T backend python -c "import importlib.util,sys; sys.exit(0 if importlib.util.find_spec('app.db.seed') or importlib.util.find_spec('app.scripts.seed') else 1)" >/dev/null 2>&1; then
    echo "Seeding data..."
    "${DC[@]}" exec -T backend python -m app.scripts.seed || "${DC[@]}" exec -T backend python -m app.db.seed || true
fi

cat <<EOF

NEXUS is up.
  App (nginx):  http://localhost:${HTTP_PORT}
  API docs:     http://localhost:${HTTP_PORT}/docs
  Health:       http://localhost:${HTTP_PORT}/health

Logs: ${DC[*]} logs -f      Stop: ${DC[*]} down
EOF
