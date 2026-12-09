#!/bin/sh
# Mentora local QA sandbox (never touches the live Supabase project or mentaura.me).
#
#   sh tests/qa-sandbox/run.sh fresh     # new empty database: baseline schema + all forward migrations, then build + start
#   sh tests/qa-sandbox/run.sh           # keep the database, copy the current code, build, restart the API + Vercel simulator
#   sh tests/qa-sandbox/run.sh nobuild   # same, but skip `vite build` (API-only changes)
#   sh tests/qa-sandbox/run.sh stop      # stop all three processes
#
# Ports: 54401 fake Supabase (PGlite), 5055 server.js, 5180 Vercel simulator (dist/ + vercel.json rules).
# The app is copied to $SANDBOX_DIR (default: %TEMP%/mentora-qa-sandbox) so the repo is never modified.
# First time: (cd tests/qa-sandbox && npm install)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
P="$(cd "$HERE/../.." && pwd)"
W="${SANDBOX_DIR:-${TEMP:-/tmp}/mentora-qa-sandbox}"
W="$(echo "$W" | sed 's#\\#/#g')"
DB="$W/db"; APP="$W/app"; LOG="$W/logs"
mkdir -p "$W" "$LOG"

kill_port() {
  PID=$(powershell -NoProfile -Command "(Get-NetTCPConnection -LocalPort $1 -State Listen -ErrorAction SilentlyContinue).OwningProcess" 2>/dev/null | head -1 | tr -d '\r')
  [ -n "$PID" ] && taskkill //PID "$PID" //F > /dev/null 2>&1 || true
}
wait_url() { for i in $(seq 1 30); do curl -sf -o /dev/null "$1" && return 0; sleep 1; done; echo "timeout waiting for $1"; return 1; }

if [ "$1" = "stop" ]; then for p in 54401 5055 5180; do kill_port $p; done; echo stopped; exit 0; fi

if [ "$1" = "fresh" ]; then
  kill_port 54401; rm -rf "$DB"
fi
if ! curl -sf -o /dev/null "http://127.0.0.1:54401/rest/v1/"; then
  NEW=0; [ -e "$DB/PG_VERSION" ] || NEW=1
  (cd "$HERE" && node standin.mjs 54401 "$DB" "$LOG/standin.log" baseline_schema.sql > "$LOG/standin.out" 2>&1 < /dev/null &)
  wait_url "http://127.0.0.1:54401/rest/v1/"
  if [ "$NEW" = "1" ]; then
    curl -sf -X POST --data-binary @"$HERE/sandbox_prelude.sql" http://127.0.0.1:54401/__sql > /dev/null
    # every forward migration in order; 08 (notifications partitioning) is not for live/sandbox use
    for f in $(ls "$P/supabase/migrations/" | grep -E '^2026(11|12)[0-9]{2}_[0-9]{2}_.*\.sql$' | grep -v rollback | grep -v '_08_notifications_partitioning' | sort); do
      code=$(curl -s -o "$LOG/mig.out" -w '%{http_code}' -X POST --data-binary @"$P/supabase/migrations/$f" http://127.0.0.1:54401/__sql)
      echo "migration $f -> $code"; [ "$code" = "200" ] || { cat "$LOG/mig.out"; exit 1; }
    done
  fi
fi

# copy the working tree (no node_modules, no .env of the real project)
for d in src server api public scripts; do rm -rf "$APP/$d"; mkdir -p "$APP"; cp -r "$P/$d" "$APP/$d"; done
for f in server.js vite.config.ts index.html package.json tsconfig.json tsconfig.app.json tsconfig.node.json vercel.json; do cp "$P/$f" "$APP/$f"; done
cp "$HERE/sandbox.env" "$APP/.env"
[ -e "$APP/node_modules" ] || powershell -NoProfile -Command "New-Item -ItemType Junction -Path '$(cygpath -w "$APP/node_modules")' -Target '$(cygpath -w "$P/node_modules")' | Out-Null"

if [ "$1" != "nobuild" ]; then
  (cd "$APP" && set -a && . ./.env && set +a && node scripts/build-seo.mjs sitemap > "$LOG/build.log" 2>&1 && npx vite build >> "$LOG/build.log" 2>&1 && node scripts/build-seo.mjs prerender >> "$LOG/build.log" 2>&1) || { tail -30 "$LOG/build.log"; exit 1; }
  grep -iE "error|built in" "$LOG/build.log" | sed 's/\x1b\[[0-9;]*m//g' | head -5
fi

kill_port 5055; kill_port 5180
(cd "$APP" && node server.js > "$LOG/server.log" 2>&1 < /dev/null &)
(node "$HERE/vercel-sim.mjs" "$APP/dist" 5180 5055 "$LOG/api_calls.log" "$APP/vercel.json" > "$LOG/sim.log" 2>&1 < /dev/null &)
wait_url http://127.0.0.1:5055/api/health
wait_url http://127.0.0.1:5180/
curl -s http://127.0.0.1:5180/api/health; echo
