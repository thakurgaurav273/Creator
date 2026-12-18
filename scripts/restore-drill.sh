#!/usr/bin/env bash
# Restore rehearsal against the local compose stack (docs/RUNBOOK.md, "Backups and restore").
# Dumps the database, restores it into a new one, runs `migrate` against the copy, compares every table's row count,
# starts a second API on the copy and compares the console's Overview totals. Removes what it created at the end.
# It reads the source database and never writes to it. Needs .e2e/staff.json (run `pnpm test:e2e` first).
set -euo pipefail
cd "$(dirname "$0")/.."

SRC=grovyn
COPY=grovyn_restore_drill
PORT=3100
NAME=grovyn-restore-api
DUMP=/tmp/restore-drill.dump
START=$(date +%s)

pg() { docker compose exec -T postgres "$@"; }
sql() { pg psql -U postgres -d "$1" -tAq -v ON_ERROR_STOP=1 -c "$2"; }
cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  sql postgres "DROP DATABASE IF EXISTS $COPY WITH (FORCE)" >/dev/null || true
  pg rm -f "$DUMP" || true
}
if [ -n "$(sql postgres "SELECT 1 FROM pg_database WHERE datname = '$COPY'")" ]; then
  echo "Database $COPY already exists; not touching it." >&2
  exit 1
fi
trap cleanup EXIT

counts() {
  sql "$1" "SELECT schemaname||'.'||tablename||' '||(xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, tablename), false, true, '')))[1]::text
            FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1"
}

echo "1. Back up $SRC"
pg pg_dump -U postgres -Fc -f "$DUMP" "$SRC"
echo "   $(pg stat -c %s "$DUMP") bytes"

echo "2. Restore into $COPY"
sql postgres "CREATE DATABASE $COPY OWNER app_migrator" >/dev/null
sql postgres "GRANT CONNECT ON DATABASE $COPY TO app_runtime" >/dev/null
pg pg_restore -U postgres --exit-on-error -d "$COPY" "$DUMP"

echo "3. Migrate the copy"
docker compose run --rm --no-deps -T \
  -e DATABASE_MIGRATOR_URL="postgres://app_migrator:${APP_MIGRATOR_PASSWORD:-local-migrator-pw}@postgres:5432/$COPY" \
  migrate node dist/cli/migrate.js up 2>&1 | tail -3

echo "4. Compare row counts"
# Captured first, so a failed read stops the script instead of comparing two empty results.
src_counts=$(counts "$SRC")
copy_counts=$(counts "$COPY")
[ -n "$src_counts" ]
if diff <(echo "$src_counts") <(echo "$copy_counts"); then
  echo "   all $(echo "$copy_counts" | wc -l | tr -d ' ') tables match"
else
  echo "   row counts differ (see above)" >&2
  exit 1
fi

echo "5. Start an API on the copy and compare the console Overview"
docker compose run -d --no-deps --name "$NAME" -p "127.0.0.1:$PORT:3000" \
  -e DATABASE_URL="postgres://app_runtime:${APP_RUNTIME_PASSWORD:-local-runtime-pw}@postgres:5432/$COPY" api >/dev/null
for _ in $(seq 1 30); do curl -fs "http://127.0.0.1:$PORT/readyz" >/dev/null && break; sleep 1; done
curl -fs "http://127.0.0.1:$PORT/readyz" >/dev/null

# The staff session is in the backup too, so the same cookie signs in to both.
COOKIE=$(node -e '
  const fs = require("fs");
  let s = JSON.parse(fs.readFileSync(".e2e/staff.json", "utf8")).storageState;
  if (typeof s === "string") s = JSON.parse(s.trim().startsWith("{") ? s : fs.readFileSync(s, "utf8"));
  process.stdout.write(s.cookies.map((c) => c.name + "=" + c.value).join("; "));
')
overview() {
  curl -fsS -H "Cookie: $COOKIE" "http://127.0.0.1:$1/api/v1/admin/overview" |
    node -e 'let d="";process.stdin.on("data",(c)=>(d+=c)).on("end",()=>{const o=JSON.parse(d);delete o.generatedAt;console.log(JSON.stringify(o,null,1))})'
}
src_overview=$(overview 3000)
copy_overview=$(overview $PORT)
[ -n "$src_overview" ]
if diff <(echo "$src_overview") <(echo "$copy_overview"); then
  echo "   Overview totals match"
else
  echo "   Overview differs (see above)" >&2
  exit 1
fi
echo "Restore drill passed in $(($(date +%s) - START)) s."
