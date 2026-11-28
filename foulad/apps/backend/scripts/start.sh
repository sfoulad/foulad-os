#!/bin/sh
# Applies pending migrations (idempotent) and starts Medusa.
# MEDUSA_WORKER_MODE=shared runs API + background worker in one process.
set -e
if [ "${MEDUSA_WORKER_MODE:-shared}" != "worker" ] && [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  npx medusa db:migrate
fi
exec npx medusa start
