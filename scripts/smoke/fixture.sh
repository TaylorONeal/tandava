#!/usr/bin/env bash
# Start a throwaway local Supabase for the Stripe smoke test: every migration,
# the two payment functions, one test studio with one class pack, and the marker
# that scripts/smoke/local-store.mjs requires. Local Docker only, no hosted project.
#
#   SUPABASE_CLI=supabase bash scripts/smoke/fixture.sh /path/to/new-dir
#
# Needs Docker, psql and the Supabase CLI. Set STRIPE_TEST_KEY to a Stripe test key
# to create real test-mode Checkout Sessions; without it only the webhook half can
# run (scripts/smoke/webhook-smoke.mjs). Writes the values the smoke scripts need to
# <dir>/smoke.env, and to $GITHUB_ENV when that is set. Everything in it belongs to
# this local stack, and it never holds the Stripe key.
# Stop it with: supabase stop --no-backup --workdir <dir>
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="${1:?usage: fixture.sh <new directory>}"
cli="${SUPABASE_CLI:-supabase}"
key="${STRIPE_TEST_KEY:-}"
if [[ -n "$key" && ! "$key" =~ ^(sk|rk)_test_ ]]; then
  echo "STRIPE_TEST_KEY must be a Stripe test key; refusing to start." >&2; exit 2
fi
if [[ -e "$work" ]]; then echo "$work already exists; pass a new directory." >&2; exit 2; fi
for command in docker psql openssl; do
  command -v "$command" >/dev/null || { echo "$command is required" >&2; exit 2; }
done

# A copy, so the repo gets no local config and the CLI cannot find a linked project.
umask 077
mkdir -p "$work/supabase/functions" "$work/src"
work="$(cd "$work" && pwd)"
cp -R "$repo/supabase/migrations" "$work/supabase/migrations"
cp -R "$repo"/supabase/functions/{_shared,stripe-checkout,stripe-webhook,deno.json} "$work/supabase/functions/"
cp -R "$repo/src/lib" "$work/src/lib" # the webhook imports shared helpers from here
cat > "$work/supabase/config.toml" <<'TOML'
project_id = "tandava-stripe-smoke"

# Same as production: Stripe signs its requests, it does not send a Supabase JWT.
[functions.stripe-webhook]
verify_jwt = false
TOML

webhook_secret="whsec_$(openssl rand -hex 24)"
# "direct" charges the platform's own test account, so no connected account is needed.
cat > "$work/supabase/functions/.env" <<ENV
STRIPE_SECRET_KEY=${key:-none}
STRIPE_WEBHOOK_SECRET=$webhook_secret
STRIPE_CONNECT_MODE=direct
ENV

"$cli" start --workdir "$work" \
  -x studio,imgproxy,mailpit,logflare,vector,realtime,storage-api,postgres-meta,supavisor > "$work/start.log" 2>&1 \
  || { echo "supabase start failed:" >&2; tail -40 "$work/start.log" >&2; exit 1; }

status="$("$cli" status -o env --workdir "$work" 2>/dev/null)"
value() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" <<<"$status" | head -1; }
api_url="$(value API_URL)"; db_url="$(value DB_URL)"
anon_key="$(value ANON_KEY)"; service_key="$(value SERVICE_ROLE_KEY)"
[[ -n "$api_url" && -n "$db_url" && -n "$anon_key" && -n "$service_key" ]] \
  || { echo "supabase status did not report the local URLs and keys" >&2; exit 1; }

pack_id="$(psql "$db_url" -X -qAt -v ON_ERROR_STOP=1 -f "$repo/scripts/smoke/fixture.sql")"
[[ "$pack_id" =~ ^[0-9a-f-]{36}$ ]] || { echo "Seeding the test pack failed" >&2; exit 1; }

cat > "$work/smoke.env" <<ENV
SUPABASE_URL=$api_url
SMOKE_DATABASE_URL=$db_url
SUPABASE_ANON_KEY=$anon_key
SUPABASE_SERVICE_ROLE_KEY=$service_key
SMOKE_CLASS_PACK_TYPE_ID=$pack_id
STRIPE_WEBHOOK_SECRET=$webhook_secret
ENV
if [[ -n "${GITHUB_ENV:-}" ]]; then cat "$work/smoke.env" >> "$GITHUB_ENV"; fi
echo "Local Stripe smoke fixture is ready: $work/smoke.env"
