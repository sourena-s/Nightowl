#!/bin/sh
# Tests the social schema on a throwaway database: PGHOST/PGPORT/PGUSER must point at a Postgres 15+ server.
set -e
here=$(dirname "$0")
dropdb --if-exists nightowl_test >/dev/null 2>&1 || true
createdb nightowl_test
psql -q -v ON_ERROR_STOP=1 -d nightowl_test -f "$here/stub_supabase.sql"
psql -q -v ON_ERROR_STOP=1 -d nightowl_test -f "$here/../migrations/20261203000000_social.sql"
psql -q -v ON_ERROR_STOP=1 -d nightowl_test -f "$here/../migrations/20261203000000_social.sql"   # must be re-runnable
psql -qtA -v ON_ERROR_STOP=1 -d nightowl_test -f "$here/social_test.sql" 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //'
