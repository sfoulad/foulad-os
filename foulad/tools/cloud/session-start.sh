#!/bin/bash
# Sedra-Core SessionStart hook for Claude Code cloud sessions (no-op anywhere else).
# Services are not kept between sessions, so this starts Postgres and Redis, migrates the local
# database, seeds it if empty, starts the backend (medusa develop) and refreshes the QA fixtures.
# It never fails the session: problems are reported in one line and logged under /tmp.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0

REPO="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../../.." && pwd)}"
BACKEND="$REPO/foulad/apps/backend"
# Overrides for testing this hook without touching the session's own backend: SEDRA_PORT (default 9000),
# SEDRA_DEV_ENV (default /root/.config/sedra/dev.env); DATABASE_URL and REDIS_URL come from the environment.
PORT="${SEDRA_PORT:-9000}"
SUFFIX=$([ "$PORT" = 9000 ] || echo "-$PORT")
LOG="/tmp/sedra-session-start$SUFFIX.log"
BACKEND_LOG="/tmp/sedra-backend$SUFFIX.log"
DEV_ENV="${SEDRA_DEV_ENV:-/root/.config/sedra/dev.env}"
export PATH=/usr/local/bin:$PATH   # Node 24 (the image puts Node 22 first)
: > "$LOG"

fail() { echo "Sedra session start: $1 (see $LOG)"; exit 0; }
[ -f "$BACKEND/package.json" ] || fail "backend not found at $BACKEND"
[ -d "$BACKEND/node_modules" ] || fail "backend dependencies missing; run npm ci in foulad/apps/backend"

# 1. Services.
service postgresql start >>"$LOG" 2>&1 || fail "Postgres did not start"
service redis-server start >>"$LOG" 2>&1 || redis-server --daemonize yes >>"$LOG" 2>&1 || fail "Redis did not start"
for i in $(seq 1 30); do pg_isready -q -h 127.0.0.1 && break; sleep 1; done

cd "$BACKEND" || fail "cannot enter $BACKEND"

# Development secrets: created once outside the repo (normally by the environment setup script, so the seeded
# database and the keys match), then loaded for every step below. Values are never printed.
SEDRA_DEV_ENV="$DEV_ENV" bash "$REPO/foulad/tools/cloud/dev-secrets.sh" >>"$LOG" 2>&1 || fail "could not create $DEV_ENV"
set -a; . "$DEV_ENV"; set +a

# 2. Schema, plus a first seed on an empty database. The one-time data scripts are re-run after a
#    seed because on an empty database they ran before any region or business existed.
npx medusa db:migrate >>"$LOG" 2>&1 || fail "db:migrate failed"
if [ ! -f .seed-secrets.json ]; then
  npm run seed:demo >>"$LOG" 2>&1 || fail "seed:demo failed"
  for s in enable-offline-payments enable-sedra-gateways enable-sedra-sandbox-provider \
           enable-business-modules assign-website-addresses; do
    npx medusa exec "./src/migration-scripts/$s.ts" >>"$LOG" 2>&1 || fail "data script $s failed"
  done
fi

# 3. Backend on $PORT (left running for the session), then the QA fixtures, which use its API.
URL="http://localhost:$PORT"
if ! curl -sf -o /dev/null "$URL/health"; then
  PORT="$PORT" nohup setsid npx medusa develop >"$BACKEND_LOG" 2>&1 < /dev/null &
  for i in $(seq 1 90); do curl -sf -o /dev/null "$URL/health" && break; sleep 2; done
  curl -sf -o /dev/null "$URL/health" || fail "backend did not become healthy (log: $BACKEND_LOG)"
fi
[ -n "${FOULAD_DEV_AUTH_SECRET:-}" ] || fail "FOULAD_DEV_AUTH_SECRET is not set; QA fixtures skipped"
BASE_URL="$URL" DEV_AUTH_SECRET="$FOULAD_DEV_AUTH_SECRET" node "$REPO/foulad/tools/e2e/qa-fixtures.mjs" >>"$LOG" 2>&1 \
  || fail "qa-fixtures failed"

echo "Sedra session start: Postgres, Redis and backend ($URL, log $BACKEND_LOG) ready; QA fixtures refreshed."
exit 0
