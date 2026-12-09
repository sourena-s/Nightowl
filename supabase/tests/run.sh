#!/bin/sh
# Tests the social schema on a throwaway database: PGHOST/PGPORT/PGUSER must point at a Postgres 15+ server.
set -e
here=$(dirname "$0")
dropdb --if-exists tesseract_test >/dev/null 2>&1 || true
createdb tesseract_test
psql -q -v ON_ERROR_STOP=1 -d tesseract_test -f "$here/stub_supabase.sql"
for pass in 1 2; do   # every migration must be re-runnable
  for m in "$here"/../migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d tesseract_test -f "$m"; done
done
psql -qtA -v ON_ERROR_STOP=1 -d tesseract_test -f "$here/social_test.sql" 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //'
