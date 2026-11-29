#!/usr/bin/env bash
# Gives a backend its own copy of the local development database, so its test runs (global policies, plans, modules)
# can never disturb backends that other sessions are testing on the shared one.
#
#   foulad/tools/e2e/clone-db.sh <new_db_name> [source_db=foulad_os]
#   then in that worktree's foulad/apps/backend/.env:  DATABASE_URL=postgres://...@127.0.0.1:55432/<new_db_name>
#   and export the same DATABASE_URL when running the suites (locks and SQL helpers follow it).
#
# Copies with pg_dump | pg_restore (CREATE DATABASE ... TEMPLATE needs the source to have no open connections, which
# a live shared database never satisfies). Never drops or changes the source. Refuses to overwrite an existing
# database; remove a clone you no longer need with:  docker exec <container> dropdb -U foulad <new_db_name>
# Local development only: the container name and user default to the dev compose stack.
set -euo pipefail
NEW="${1:?usage: clone-db.sh <new_db_name> [source_db]}"
SRC="${2:-foulad_os}"
PG="${PG_CONTAINER:-foulad-os-dev-postgres-1}"
U="${PG_USER:-foulad}"
[[ "$NEW" =~ ^[a-z][a-z0-9_]{2,62}$ ]] || { echo "database name must be lower case letters, digits and _" >&2; exit 2; }
[[ "$NEW" != "$SRC" ]] || { echo "target equals source" >&2; exit 2; }
if docker exec "$PG" psql -U "$U" -d postgres -tAc "select 1 from pg_database where datname='$NEW'" | grep -q 1; then
  echo "database $NEW already exists (drop it yourself if you mean to replace it)" >&2; exit 1
fi
docker exec "$PG" createdb -U "$U" "$NEW"
docker exec "$PG" sh -c "pg_dump -U '$U' -Fc '$SRC' | pg_restore -U '$U' -d '$NEW' --no-owner"
echo "cloned $SRC -> $NEW ($(docker exec "$PG" psql -U "$U" -d "$NEW" -tAc "select count(*) from information_schema.tables where table_schema='public'") tables)"
