#!/usr/bin/env bash
# Backs up the shop's Neon database and proves the file: it is restored into a throw-away PostgreSQL and counted.
# Needs PostgreSQL 18 programs and BACKUP_URL, the read-only backup user from: npm run db:production -- --backup-user
set -euo pipefail
: "${BACKUP_URL:?BACKUP_URL is not set}"
fail() { echo "BACKUP FAILED: $*" >&2; exit 1; }
sql() { psql "$1" -qtAX -v ON_ERROR_STOP=1 -c "$2" | tr -d '\r'; }

# row-level security would silently hide the rows of a table that this user has no rule for
hidden=$(sql "$BACKUP_URL" "SELECT string_agg(c.relname, ', ') FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity
  AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polroles @> ARRAY[(SELECT oid FROM pg_roles WHERE rolname = current_user)])")
[ -z "$hidden" ] || fail "the backup user cannot read: $hidden. Run: npm run db:production -- --update"

names="Business User Product Party Invoice InvoiceLine Payment StockMovement LedgerEntry"
query="SELECT concat_ws(' '$(for n in $names; do printf ', (SELECT count(*) FROM "%s"%s)' "$n" "$([ "$n" = Invoice ] && echo " WHERE status <> 'HELD'")"; done))"
before=$(sql "$BACKUP_URL" "$query")
[ "${before%% *}" -ge 1 ] || fail "there is no shop in this database"

file="yaana-$(TZ=IST-5:30 date +%Y-%m-%d_%H-%M).sql"
# Left out: a setting only Neon knows, and the rules that name Neon's database users (db:production -- --update makes them again)
pg_dump --no-owner --no-privileges --enable-row-security "$BACKUP_URL" | tr -d '\r' |
  sed -E '/^ALTER TABLE ONLY .* SET \(pg_attver=[0-9]+\);$/d; /^CREATE POLICY yc_(app|backup) ON /d' > "$file"

tmp=$(mktemp -d); as=""; if [ "$(id -u)" = 0 ]; then chown postgres "$tmp"; as="gosu postgres"; fi
trap '$as pg_ctl -D "$tmp/data" -m immediate stop > /dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
$as initdb -D "$tmp/data" -U postgres --auth=trust --encoding=UTF8 --locale=C > /dev/null
printf "port = 5999\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\n" >> "$tmp/data/postgresql.conf"
$as pg_ctl -D "$tmp/data" -l "$tmp/log" -w start > /dev/null
copy="postgresql://postgres@127.0.0.1:5999/postgres"
psql "$copy" -qX -v ON_ERROR_STOP=1 -1 -f "$file" > /dev/null || fail "the file does not restore"
after=$(sql "$copy" "$query")
a=($after); i=0
for n in $before; do [ "${a[$i]}" -ge "$n" ] || fail "rows are missing in the restored copy ($names: $before / $after)"; i=$((i + 1)); done
[ "$(sql "$copy" 'SELECT COALESCE(sum(debit) - sum(credit), 0) = 0 FROM "LedgerEntry"')" = t ] || fail "the accounts in the restored copy do not agree"

gzip -9 "$file"
echo "Backup OK: $file.gz, restored and checked ($names: $after)"
