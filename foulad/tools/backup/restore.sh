#!/usr/bin/env bash
# Restore drill / disaster recovery. See foulad/docs/runbook.md#restore.
#   BACKUP_ENCRYPTION_KEY=... TARGET_DATABASE_URL=postgres://... ./restore.sh foulad-os-<ts>.dump.enc
# 1) fetch:   wrangler r2 object get foulad-os-backups/db/<name> --file <name> --remote
# 2) decrypt: node decrypt.mjs
# 3) restore: pg_restore (v18) into an EMPTY database, then point DATABASE_URL at it.
set -euo pipefail
IN="$1"; OUT="${IN%.enc}"
node "$(dirname "$0")/decrypt.mjs" "$IN" "$OUT"
docker run --rm --network host -v "$PWD:/w" postgres:18-alpine \
  pg_restore --no-owner --no-privileges --exit-on-error -d "$TARGET_DATABASE_URL" "/w/$(basename "$OUT")"
rm -f "$OUT"
echo "restore complete"
