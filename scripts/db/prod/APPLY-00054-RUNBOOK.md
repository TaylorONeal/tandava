# Apply migration 00054 to tandava-prod: runbook

Goal: apply migration 00054 (studio Stripe fields guard) to the hosted
tandava-prod database. It is defense in depth for the Dec 1 2026 audit
HIGH TANDAVA-ADMIN-STRIPE-01 (a studio admin could redirect Stripe
payouts by PATCHing `studios.stripe_account_id` through PostgREST).

00046 (applied Dec 1) closed the finding with column grants. The RLS
policy "Owners and admins can update studios" still allows the row
update, so any later broad re-grant (like 00045's) would reopen it.
00054 adds a `BEFORE INSERT OR UPDATE` trigger on `studios` that refuses
changes to `stripe_account_id`, `stripe_charges_enabled` and
`stripe_onboarding_complete` unless the statement runs as `service_role`
or a role with BYPASSRLS or superuser (`postgres`, `supabase_admin`, and
SECURITY DEFINER functions they own, such as `set_studio_charges_enabled`).
Studio owners and admins are refused too: they connect Stripe through the
`stripe-connect` function, never by writing the account id.

Merging the PR that lands these files applies nothing to prod.

## Files (`scripts/db/prod/`)

- `preflight-00054.sql`: read-only, one statement, run first
- `apply-00054.sql`: 00054 in one `BEGIN; ... COMMIT;` transaction with a
  guard block. The 00054 section is byte-identical to
  `supabase/migrations/00054_studio_stripe_guard.sql`.
- `verify-00054.sql`: read-only, one statement, 10 checks, run after

## Order on prod

Prod has no migration tracking table. Read from the schema on Dec 2 2026:
00001-00044 and 00046-00053 are applied (00046 went on Dec 1, after 00053).
00054 only creates a function and a trigger. It grants and revokes nothing
on tables, so the order difference that bit 00046 cannot happen here.

The preflight was run read-only against prod on Dec 2 2026: `stop_reason`
null, `postgres` has BYPASSRLS, the webhook RPC is owned by `postgres`,
00046's ACL is in place, no guard yet, 1 studio with a Stripe account.

## Prerequisites

- Prod access as the Postgres role `postgres`: the Supabase connector's
  SQL tool on the tandava-prod project, or the dashboard SQL editor
  signed in with the operator account. Never write the project ref or any
  key into this repo.
- Local rehearsal green in prod order: throwaway Postgres, the stub
  (`supabase/tests/support/supabase_stub.sql`), migrations 00001-00053
  skipping 00046, then `apply-00046.sql` (PR #152), then preflight,
  `apply-00054.sql`, verify, then `supabase/tests/run.sh` against it.

## Steps

1. **Preflight.** Run `preflight-00054.sql`. Record the row.
2. **Stop if `stop_reason` is not null.** It fires when: not running as
   `postgres`; `postgres` lacks BYPASSRLS and superuser (the guard would
   block migrations and definer functions); `set_studio_charges_enabled`
   is missing or owned by an untrusted role (the Stripe webhook would
   break); 00053 absent; 00046 not applied; or the guard already exists.
3. **Apply.** Run `apply-00054.sql` once. Its guard repeats the key stop
   conditions; any error rolls everything back. A second run stops at
   the guard.
4. **Verify.** Run `verify-00054.sql`. All 10 columns must be true. If
   any is false, record which one and stop.
5. **Owner regression.** In the hosted app, as a studio owner, save a
   settings change (studio name, or the public page toggle). It must save.
6. **Stripe paths.** No action needed unless something breaks: the next
   `account.updated` webhook (or the owner opening Payments, which calls
   `stripe-connect` status) writes the flags as `service_role` or through
   the definer RPC, both allowed. Watch prod Postgres logs for
   `studios Stripe fields are managed by the server` for a day.

## If anything fails

- Apply error: the transaction rolled back; prod is unchanged. Record it.
- A legitimate path is refused (the error text above in logs): drop the
  trigger to restore the previous behaviour while you look:
  `DROP TRIGGER studios_stripe_fields_guard ON public.studios;`
  The 00046 column grants still protect the finding without it.

## Not covered

- `supabase_admin` default privileges in `public` (see the 00046 runbook).
- Other unprivileged studio columns (`id`, `slug`, `description`, logo and
  cover URLs, `brand_font`) were checked and left out: `id` cannot change
  usefully (foreign keys), and the rest are profile fields with no money
  or tenancy effect. None of them is in authenticated's UPDATE grant today.
