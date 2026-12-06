#!/usr/bin/env bash
# Spins up a throwaway PostgreSQL (no PostGIS), applies shim + migrations, runs tests/rpc-tests.sql
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; D="${PGTEST_DIR:-/tmp/pgtest}"; BIN=/usr/lib/postgresql/16/bin
rm -rf "$D"; mkdir -p "$D"; chown postgres "$D"
su postgres -c "$BIN/initdb -D $D/data -A trust >/dev/null && $BIN/pg_ctl -D $D/data -o '-p 54329 -k $D' -l $D/log -w start >/dev/null"
[ -n "${KEEP:-}" ] || trap 'su postgres -c "$BIN/pg_ctl -D $D/data stop -m fast >/dev/null" || true' EXIT
P="psql -h $D -p 54329 -U postgres -v ON_ERROR_STOP=1 -q -t -A"
$P -c "create database t" ; P="$P -d t"
$P -f "$ROOT/tests/pg-shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "== $(basename "$f")"
  sed -e 's/geography(Point, *4326)/geography/g' -e 's/using gist/using btree/g' -e '/create extension if not exists postgis/d' "$f" | $P -f -
done
echo "== rpc-tests"; $P -f "$ROOT/tests/rpc-tests.sql"
