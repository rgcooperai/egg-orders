#!/usr/bin/env bash
# Runs the migration and privacy checks against a scratch local Postgres.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres scripts/test-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
db="egg_test_$$"
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/supabase_stub.sql
psql -q -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/0001_init.sql
psql -q -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/rls_test.sql
