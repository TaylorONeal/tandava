# Apply migration 00046 to tandava-prod: runbook

Goal: apply migration 00046 (runtime API privileges) to the hosted
tandava-prod database. It closes the Dec 1 2026 security audit HIGH
TANDAVA-ADMIN-STRIPE-01: a studio admin can redirect Stripe payouts by
PATCHing `stripe_account_id` / `stripe_charges_enabled` on `studios`
through PostgREST.

Merging the PR that lands these files applies nothing to prod.

## Files (`scripts/db/prod/`)

- `preflight-00046.sql`: read-only, one statement, run first
- `apply-00046.sql`: 00046 in one `BEGIN; ... COMMIT;` transaction, plus
  00053's grants re-stated at the end (see below)
- `verify-00046.sql`: read-only, one statement, 16 checks, run after

Each file is a single statement or a single transaction on purpose: the
Supabase SQL editor shows only the last statement's result of a
multi-statement paste.

## Why the bundle is not just 00046

Prod has no migration tracking table, so its state is read from the
schema. On Dec 1 2026 prod had 00001-00044 and 00047-00053; 00045
(superseded) and 00046 were never applied. So prod runs 00046 *after*
00047-00053, the reverse of the repo order.

00046 does `REVOKE ALL` on its 161 manifest tables. Run after 00053,
that also wipes 00053's grants on two of those tables
(`service_role` SELECT/INSERT on `audit_logs`, UPDATE (`teacher_id`) on
`class_occurrences`), which the `onboarding` edge function needs for
team changes. The bundle re-states those three 00053 lines after 00046.
00047-00052 grant only on their own new tables or on functions, which
00046 does not touch.

Rehearsal result: a database built in prod order (00001-00045,
00047-00053) plus this bundle ends with the same table, column, function
and default ACLs as a fresh database built in repo order (00001-00053),
with one pre-existing difference outside the manifest:
`service_role` keeps SELECT on `account_deletion_requests` (prod has
that today; the bundle leaves it alone). Without the 00053 re-state, the
two `m53_*` verify checks come back false.

## Prerequisites

- Prod access as the Postgres role `postgres` (the owner of every public
  table). Either the Supabase connector's SQL tool on the tandava-prod
  project, or the dashboard SQL editor signed in with the operator
  account that can see tandava-prod. Never write the project ref or any
  key into this repo.
- Local rehearsal green, in **prod order**: throwaway Postgres, the
  stub (`supabase/tests/support/supabase_stub.sql`), migrations 00001
  through 00053 **skipping 00046** (00045 included: it mirrors the broad
  legacy grants prod still has), then preflight, apply, verify, then
  `npm run test:db`. Procedure: "Production database changes" in
  `docs/ai-agents/LESSONS_LEARNED.md`.

## Steps

1. **Preflight.** Run `preflight-00046.sql`. Record the row.
2. **Stop if `stop_reason` is not null.** It fires when: not running as
   `postgres`; 00044 absent; 00053 absent; authenticated already cannot
   UPDATE `studios.stripe_account_id` (00046 may already be applied); or
   a public table has an owner other than `postgres`. Do not force it.
   Also stop if `public_tables` is not 164 and you can't explain the
   difference.
3. **Apply.** Run `apply-00046.sql` once, as one transaction. Its guard
   repeats the stop conditions; any error rolls everything back.
4. **Verify.** Run `verify-00046.sql`. All 16 columns must be true. If
   any is false, do not re-run the apply; record which one and stop.
5. **Live proof (admin PATCH).** Only after step 4 passes. As a studio
   **admin** (not owner), PATCH `/rest/v1/studios?id=eq.<studio>` with
   `{"stripe_account_id": "acct_test_should_fail"}`. It must fail with
   `42501`. Also PATCH your own `profiles.email`: it must fail `42501`.
   **Never run this before the apply**: it would succeed and redirect
   payouts. It needs a real admin identity; an owner login does not
   exercise the admin path.
6. **Owner regression.** In the hosted app, as a studio owner, save a
   settings change (studio name). It must still save. Then add, change
   or remove a team member and confirm it saves (exercises the 00053
   grants via the `onboarding` function).

## If anything fails

- Apply error: the transaction rolled back, prod is unchanged. Record the
  error and stop.
- Verify check false: do not re-run the apply. Record which check and stop.
- Admin PATCH succeeds after the apply: the HIGH is still open. Record it
  and stop; do not retry the PATCH.
- Rollback, if the app breaks: re-grant only what broke, narrowly, as a
  new migration. Never re-run `apply-00045.sql` (it is blocked and would
  reopen the finding).

## Known residuals (not part of this apply)

- The RLS policy "Owners and admins can update studios" is unchanged.
  Protection is ACL-only, so a future broad re-grant would reopen the
  finding. An owner-only column-guard trigger (next free migration
  number) is the defense-in-depth follow-up.
- `supabase_admin` default privileges in `public` still grant everything
  to anon/authenticated for tables that role creates. 00046 can only
  revoke the executing creator's defaults (`postgres`). App migrations
  run as `postgres`, so this matters only for objects Supabase itself
  creates in `public`.
