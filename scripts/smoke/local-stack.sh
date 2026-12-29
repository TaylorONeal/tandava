#!/usr/bin/env bash
# Disposable local Supabase stack for the Stripe smoke (LP-1). It never talks to a
# hosted project: it runs the Supabase CLI in a fresh temp workdir that is never
# linked, applies every migration in supabase/migrations to an empty local
# database, adds one test studio and class pack, marks the database disposable,
# and serves the edge functions with STRIPE_CONNECT_MODE=direct.
#
#   bash scripts/smoke/local-stack.sh up     # start, then write the smoke env file
#   bash scripts/smoke/local-stack.sh down   # stop and delete the stack's volumes
#
# After `up`, run the smoke with the env file loaded:
#   set -a; . .smoke/local.env; set +a
#   SMOKE_OFFLINE=1 node scripts/smoke/stripe-smoke.mjs   # no Stripe key needed
#   node scripts/smoke/stripe-smoke.mjs                   # needs STRIPE_TEST_KEY
#
# STRIPE_TEST_KEY (sk_test_ or rk_test_, read when `up` runs) is handed to the functions
# so stripe-checkout can create real test-mode sessions. Without it the functions
# get a placeholder key and only the offline smoke can pass. The webhook signing
# secret is generated per run: the smoke signs its own events, so it never needs
# Stripe's. Needs: docker, the Supabase CLI, psql, node, openssl, curl.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="${SMOKE_STACK_DIR:-$repo/.smoke/stack}"
env_file="${SMOKE_ENV_FILE:-$repo/.smoke/local.env}"
project_id="tandava-stripe-smoke"

# Nothing hosted may be reachable from this script, whatever the caller exported.
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID SUPABASE_PROJECT_REF
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE

for command in supabase docker psql node openssl curl; do
  command -v "$command" >/dev/null || { echo "local-stack: $command is required" >&2; exit 2; }
done

sb() { supabase --workdir "$work" "$@"; }

down() {
  if [[ -f "$work/functions.pid" ]]; then
    kill "$(cat "$work/functions.pid")" 2>/dev/null || true
    rm -f "$work/functions.pid"
  fi
  if [[ -f "$work/supabase/config.toml" ]]; then
    sb stop --no-backup >/dev/null 2>&1 || true
  fi
}

up() {
  if [[ -n "${STRIPE_TEST_KEY:-}" && ! "$STRIPE_TEST_KEY" =~ ^(sk|rk)_test_ ]]; then
    echo "local-stack: STRIPE_TEST_KEY must be a Stripe test key (sk_test_ or rk_test_); refusing." >&2; exit 2
  fi
  down
  rm -rf "$work"
  mkdir -p "$work/supabase" "$(dirname "$env_file")"
  # The functions import ../../../src/lib, so keep the repo layout.
  cp -R "$repo/supabase/migrations" "$repo/supabase/functions" "$work/supabase/"
  cp -R "$repo/src" "$work/src"
  # The repo's lockfile is for the typecheck's newer Deno; the CLI's edge runtime
  # can't read its format, so the stack resolves the functions' imports fresh.
  rm -f "$work/supabase/functions/deno.lock"
  cat > "$work/supabase/config.toml" <<TOML
project_id = "$project_id"

[api]
enabled = true
port = 54421
schemas = ["public", "graphql_public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000

[db]
port = 54422
shadow_port = 54420
major_version = 17

[db.seed]
enabled = false

[auth]
enabled = true
site_url = "http://127.0.0.1:8080"
enable_signup = true

[auth.email]
enable_signup = true
enable_confirmations = false

[edge_runtime]
enabled = true

[functions.stripe-webhook]
verify_jwt = false

[realtime]
enabled = false

[studio]
enabled = false

[inbucket]
enabled = false

[storage]
enabled = false

[analytics]
enabled = false
TOML

  # Applies every migration in supabase/migrations to the empty local database.
  sb start

  local status api anon service db
  status="$(sb status -o env)"
  value() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" <<<"$status" | head -1; }
  api="$(value API_URL)"; anon="$(value ANON_KEY)"; service="$(value SERVICE_ROLE_KEY)"; db="$(value DB_URL)"
  [[ -n "$api" && -n "$anon" && -n "$service" && -n "$db" ]] || { echo "local-stack: could not read the stack status" >&2; exit 1; }
  # Same guard the smoke runs, before any write.
  (cd "$repo" && SUPABASE_URL="$api" SMOKE_DATABASE_URL="$db" node --input-type=module \
    -e 'import { assertLocalTargets } from "./scripts/smoke/local-store.mjs"; assertLocalTargets(process.env);')

  local pack_type
  pack_type="$(psql "$db" -X -qAt -v ON_ERROR_STOP=1 -f "$repo/scripts/smoke/local-fixture.sql" | tail -1)"
  [[ "$pack_type" =~ ^[0-9a-f-]{36}$ ]] || { echo "local-stack: fixture did not return a class pack type" >&2; exit 1; }
  # The marker the smoke's preflight requires. Only this throwaway database ever gets it.
  local admin_db="${db/postgres:postgres@/supabase_admin:postgres@}"
  psql "$db" -X -q -v ON_ERROR_STOP=1 -c "COMMENT ON DATABASE postgres IS 'tandava-stripe-smoke-disposable'" 2>/dev/null \
    || psql "$admin_db" -X -q -v ON_ERROR_STOP=1 -c "COMMENT ON DATABASE postgres IS 'tandava-stripe-smoke-disposable'"

  local webhook_secret="whsec_local$(openssl rand -hex 24)"
  umask 077
  cat > "$work/functions.env" <<ENV
STRIPE_SECRET_KEY=${STRIPE_TEST_KEY:-sk_test_no-key-offline-only}
STRIPE_WEBHOOK_SECRET=$webhook_secret
STRIPE_CONNECT_MODE=direct
PLATFORM_FEE_BPS=0
APP_URL=http://127.0.0.1:8080
ENV
  nohup supabase --workdir "$work" functions serve --env-file "$work/functions.env" > "$work/functions.log" 2>&1 &
  echo $! > "$work/functions.pid"

  # First requests download the functions' imports; wait until each answers as
  # itself: checkout's CORS preflight is 200, and the webhook refuses an
  # unsigned call with 400 (a gateway or boot error is 5xx).
  local fn method expect ok
  for check in "stripe-checkout OPTIONS 200" "stripe-webhook POST 400"; do
    read -r fn method expect <<<"$check"
    ok=""
    for _ in $(seq 1 90); do
      code="$(curl -s -o /dev/null -w '%{http_code}' -X "$method" "$api/functions/v1/$fn" || true)"
      if [[ "$code" == "$expect" ]]; then ok=1; break; fi
      sleep 2
    done
    [[ -n "$ok" ]] || { echo "local-stack: $fn did not start; see $work/functions.log" >&2; tail -20 "$work/functions.log" >&2; exit 1; }
  done

  cat > "$env_file" <<ENV
SUPABASE_URL=$api
SUPABASE_ANON_KEY=$anon
SUPABASE_SERVICE_ROLE_KEY=$service
SMOKE_DATABASE_URL=$db
SMOKE_CLASS_PACK_TYPE_ID=$pack_type
STRIPE_WEBHOOK_SECRET=$webhook_secret
ENV
  echo "local-stack: up at $api, smoke env in $env_file"
}

case "${1:-}" in
  up) up ;;
  down) down; rm -rf "$work"; echo "local-stack: down" ;;
  *) echo "usage: $0 up|down" >&2; exit 2 ;;
esac
