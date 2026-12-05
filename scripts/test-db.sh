#!/usr/bin/env bash
# Runs the migrations and database checks against a scratch local Postgres.
# Each test file gets a fresh database.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres scripts/test-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
db="egg_test_$$"

run() {
  local out status=0
  out=$(psql -q -X -v ON_ERROR_STOP=1 -d "$db" -f "$1" 2>&1) || status=$?
  printf '%s\n' "$out" | grep -E 'NOTICE:  ok|ERROR|FAIL|PASSED' | sed 's/^.*NOTICE:  //' || true
  return "$status"
}

for t in supabase/tests/*_test.sql; do
  echo "== $t"
  createdb "$db"
  trap 'dropdb --if-exists "$db"' EXIT
  run supabase/tests/supabase_stub.sql
  for m in supabase/migrations/*.sql; do run "$m"; done
  run "$t"
  dropdb "$db"
done
