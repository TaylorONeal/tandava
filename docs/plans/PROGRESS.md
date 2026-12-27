# Launch v1 progress and continuation

[December 27 local release checks](#december-27-local-release-checks). Previous checkpoint: [December 24](#2026-12-24-current-state). Work lands on `main` through PRs. The earlier integration on `codex/app-store-excellence` is covered in the [October 21 checkpoint](#2026-10-21-two-app-launch-integration-and-hardening-local). Earlier entries retain their original candidate and scope. Why: [PRD-launch-v1.md](PRD-launch-v1.md). Ordered tasks and IDs: [BACKLOG.md](BACKLOG.md). Diagrams: [07-launch-architecture](../developer/07-launch-architecture.md). Pick the first NEXT task whose Needs are DONE.

Original launch branch: `codex/launch-v1` (merged). Plan docs (kept outside this repo):
`docs/plans/2026-10-04-launch-v1.md`, `docs/plans/2026-10-04-test-plan.md`.

## Done
- LV1-1a  DB: `discover_classes` RPC (00019), types, DataProvider method
- LV1-1b  DB: RLS recursion fix + RLS on 3 tables (00020), book_class fixes (00021)
- LV1-1c  Existing migrations 00005/00008/00009 repaired so a clean DB applies (flagged, see below)
- LV1-2a  Discover page `/discover`, `src/lib/discover.ts`, `useDiscover`, funnel events
- LV1-2b  Home mode switch `VITE_HOME_MODE=platform|discover` (default platform), `homeMode.ts`
- LV1-3a  Embed framing allowed only under `/embed/*` (vercel.json + test)
- LV1-4a  SQL tests: `supabase/tests/` (isolation, discover, booking, last-spot race)

- LV1-5a  W1 security: RLS on 10 tables, policies for 26 more (00022, 00023), SEC tests
- LV1-5b  W3 booking integrity: entitlement ledger, one waitlist path, check_in_booking (00024)
- LV1-5c  W2 payments: stripe_events, SQL fulfilment, thin webhook, checkout hardening (00025)
- LV1-5d  W4 book_class_auto (00026), return-to-intent auth, storefront Book/Buy buttons
- LV1-5e  W0 CI (`.github/workflows/ci.yml`) and `npm run test:db`
- LV1-6a  Docs: PRD, backlog, diagrams, lessons, env drift

## Not done: see BACKLOG.md (the list below is the older, pre-audit view)
1. Storefront: honor `?class=`, let a guest pick a class and sign up after selection (E2E-01)
2. `/for-studios` page; move open-source pitch under `/open-source` copy
3. Policies for 26 tables with RLS on and no policy (client sees nothing)
4. Playwright E2E (decision: add `@playwright/test` devDependency?)
5. Verify embed header rule on a real Vercel preview
6. Studio onboarding under 30 minutes; pilot with up to 3 studios

## Run it
```
npm run typecheck && npm test && npm run build
supabase start && supabase db reset && npm run test:db   # throwaway local DB, never production
```

## Flags for review
- Edited already-applied migrations 00005, 00008, 00009 (CLAUDE.md says new files for schema changes). Needed for clean-DB apply; production already applied the old text, so confirm no drift.
- 00008 policies now allow any active staff, not only owner/admin. Check least privilege.
- Flip `VITE_HOME_MODE=discover` only after ~5 discoverable studios (`DISCOVER_HOME_MIN_STUDIOS`).


## 2026-10-07: production database provisioned
- Supabase: org Purafield Studio (Free), project `tandava-prod` ref `<project-ref>`, East US (Ohio). Account: the Purafield operator account.
- Migrations 00001..00027 applied via SQL editor from commit e79238e. Verified by function list (hold_spot, book_class_auto, check_in_booking, stripe fulfilment). Security advisor: 0 errors, 48 warnings (Function Search Path Mutable on legacy invoker/trigger functions; fix in a new migration, not yet written). Not tracked in `supabase_migrations` history (run by hand); use `supabase migration repair` before any `db push`.
- Cloudflare Turnstile widget "Tandava" created (site key public; secret stays with the maintainer). Stripe: Purafield Studio sandbox with Connect enabled (marketplace).
- Next: edge functions (stripe-checkout, stripe-webhook, stripe-connect, email) need a Supabase access token or dashboard deploy; set secrets; Vercel env vars; Auth SMTP and captcha; seed first tenant.

2026-10-07 (later): edge functions deployed (6, ACTIVE), Stripe sandbox webhook `tandava-prod` created (7 events, Your-account scope), Supabase secrets set via scripts/set-secrets.sh, Auth site URL + redirect allowlist set, Vercel env vars VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY / VITE_TURNSTILE_SITE_KEY / VITE_HOME_MODE saved (Production + Preview). Vercel team is already Pro. Do NOT redeploy production from main: it predates the launch code. Test on the PR preview. Open: Stripe Connected-accounts webhook for account.updated, Resend + SMTP, Turnstile secret in Supabase Auth, audit the old Vercel "_MODE" variable.

## 2026-10-08: launch day state
- Merged to main and live on tandavastudio.com: #64 (launch v1), #74 (owner-first copy, expired-link resend, robots fix), #75 (Turnstile widget), #76 (captcha on resend). Prod DB matches main: main's 00019..00024 plus 00034 applied by hand 2026-10-08; ours are 00025..00033 (renumbered files, already applied 2026-10-07).
- Email: Resend verified purafieldstudio.com; Supabase Auth SMTP via the Resend integration; six branded auth templates live; reset email delivered. Edge secret EMAIL_FROM = hello@purafieldstudio.com.
- Edge functions on prod: stripe-checkout, stripe-connect, stripe-portal, onboarding, email, stripe-webhook (all match main) plus express-book (deployed 2026-10-08 via Supabase MCP, verify_jwt off, smoke-tested 400/404). Not deployed: import-members, push, sms (not used at launch).
- Open:
  - `EXPRESS_IP_SALT` secret unset: express-book skips per-IP limiting and keeps the per-email limit. Set it in Supabase > Edge Functions > Secrets with any long random value.
  - Captcha: `VITE_TURNSTILE_SITE_KEY` is already set in Vercel, so the widget is live. Last step is the Turnstile secret key in Supabase Auth > Attack Protection.
  - Seed Purafield Studio as a hidden test studio (the maintainer resets the operator account's app password via /auth/reset, signs in, onboarding), then Stripe sandbox purchase, refund and webhook replay.
  - #72 (attribution phase 1) edits stripe-webhook and adds migration 00035: check it keeps fulfill_stripe_checkout before merging, and apply 00035 by hand.
  - Copy audit C-3 (translations) and C-5 (onboarding copy). `www.tandavastudio.com` missing from the Supabase redirect allow-list.

## 2026-10-09: launch day 2 state
- Merged to main and live (Vercel production READY on 8fda0c1): #77 (docs), #78 (CSP, fonts, noindex on mock pages, prerender anchor), #79 (no chunk-reload loop when sessionStorage is blocked), #80 (owner-signup translations, 17 locales), #81 (onboarding copy names Tandava Discover), #82 (Settings saves the real studio; Discover and Express Booking switches persist).
- Removed the static `canonical` in index.html that pointed every route at `https://tandava.yoga`; SEOHead sets per-page canonicals on tandavastudio.com.
- Merging: #83 added `.claude/settings.json` on main with a squash-merge allow rule. Sessions started after it landed should be able to merge on the maintainer's explicit "merge" (rules in CLAUDE.md); not yet proven by a real merge. Sessions that started before it cannot, and hand the maintainer the PR links in order.
- `/demo` now sets its own canonical (it is in the sitemap and had none once the static one went).
- Still open, in order:
  1. The maintainer: reset the operator account's app password at https://tandavastudio.com/auth/reset (regular Chrome), sign in, reply "in". Then seed Purafield Studio as a hidden test studio and run the Stripe sandbox purchase, refund and webhook tests (W7-1).
  2. The maintainer: `EXPRESS_IP_SALT` at https://supabase.com/dashboard/project/<project-ref>/functions/secrets (any long random value).
  3. The maintainer: Turnstile secret at https://supabase.com/dashboard/project/<project-ref>/auth/protection
  4. #72 (attribution phase 1): needs review. On merge, apply `scripts/db/prod/apply-00035.sql` by hand first, then redeploy stripe-webhook and any other changed function (deploy order is in its `docs/OPERATOR_SETUP.md`).
  5. Settings tabs beyond the studios row still placeholder (BACKLOG).

## 2026-10-09 (later): first live test studio
- the operator account reset and signed in. Onboarding created hidden studio "Purafield Studio (test)" (slug `purafield-studio-test-eejz`, discoverable off, America/Chicago): one offering (Test Vinyasa, $20 drop-in, capacity 10), a Saturday 10:00 weekly rule, a $99 membership and a 5-class pack.
- Found: the weekly rule never became bookable classes (no code turned `schedule_rules` into `class_occurrences`). Fixed by 00036 (trigger on rules, owner/admin top-up RPC, daily pg_cron job, backfill). Applied to prod 2026-10-09 by the maintainer via the SQL editor; verified: 8 Saturdays from 2026-10-10 10:00 CT, cron job `generate-class-occurrences` 07:15 UTC, anon cannot execute.
- 00037 (rule start date in studio time) and an onboarding fix (re-saving the class step edits the studio's first rule instead of adding a second) follow from the #85 review. Prod: apply `scripts/db/prod/apply-00037.sql` and redeploy the `onboarding` edge function after merge.
- Found: Stripe refused `stripe-connect` ("Accounts v1 not recommended for new Connect integrations"). Accounts v1 support turned on in the Purafield Studio sandbox (the maintainer's call, 2026-10-09). Live mode needs the same setting or a move to Accounts v2 (BACKLOG).
- Found: after sign-in a real owner lands on `/schedule` with Oxatl sample data, and the manage header says "Tandava Yoga" with sample notifications (BACKLOG).
- Turnstile shows "Verification failed" in the maintainer's Chrome. Do not add the Turnstile secret to Supabase Auth until the widget passes; check the widget hostnames first.

## 2026-10-09 (evening): Stripe ready, launch path set
- #85 merged (cfa9aa3). 00036 and 00037 applied to prod by the maintainer; onboarding edge function v4 deployed (re-saving the class step edits the first rule).
- Stripe sandbox (platform `acct_1UNlJxL4WU0kwuiF`, "Purafield Studio sandbox"): test studio connected account `acct_1UOSAmL4K6KVihAt` Enabled, charges and payouts on, Stripe test bank. `studios.stripe_charges_enabled` = true.
- Webhook destinations, both Active: `tandava-prod` (Your account, 7 events) and `tandava-prod-connect` (Connected accounts, `account.updated`). `STRIPE_CONNECT_WEBHOOK_SECRET` set by the maintainer in Supabase. `stripe_events` is still empty: no purchase yet.
- Found: the test studio's page `/s/purafield-studio-test-eejz` says "Studio not available". Storefront RPCs and express-book gate on `discoverable`, so a studio outside Discover cannot sell. LP-2.
- Launch path written as gates LP-1..LP-14 at the top of BACKLOG.md. Next: LP-1 (sandbox smoke purchases), with Discover temporarily on for the test studio, then LP-1b (every webhook event).

## 2026-10-09 (later): attribution phase 1 (#72) live in the database
- 00035 applied to prod by the maintainer (SQL editor, bundle `scripts/db/prod/apply-00035.sql`, sha 654754f0ed69). Verified read-only: checkout, renewal, claim and opt-in functions present, `automation_settings` present, `bookings.confirmed_at` present, `analytics_sessions.profile_id` FK is ON DELETE SET NULL, 0 RLS tables without a policy, anon cannot write conversions. 00036 and 00037 also on prod.
- Edge functions deployed from the #72 branch via Supabase MCP, each bundled to one file with esbuild (`npx esbuild supabase/functions/<fn>/index.ts --bundle --format=esm --platform=neutral --external:'https://*'`): stripe-webhook v5, stripe-checkout v5, express-book v3, analytics-session v1 (new), unsubscribe v1 (new), run-automations v1 (new). verify_jwt off for all but stripe-checkout. Smoke-tested: webhook 400 without signature, checkout 401 "Not authenticated", express-book 404 for an unknown studio, analytics-session `{sessionId:null}` for an unknown studio, unsubscribe 400 invalid_link, run-automations 403 without the cron secret.
- Codex review loop closed: 4aadad7 "Didn't find any major issues". Deferred: W7-7..W7-11 (W7-10 needs a migration).
- Still open, in order:
  1. The maintainer: merge #72 (https://github.com/TaylorONeal/tandava/pull/72). Merging deploys the frontend to tandavastudio.com.
  2. The maintainer: `ANALYTICS_IP_SALT` (and `EXPRESS_IP_SALT`) at https://supabase.com/dashboard/project/<project-ref>/functions/secrets, any long random value each.
  3. Automations stay in dry run until `AUTOMATIONS_CRON_SECRET`, `AUTOMATIONS_UNSUBSCRIBE_SECRET`, `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and then `AUTOMATIONS_ENABLED=true` are set, plus the hourly cron call (docs/OPERATOR_SETUP.md).

## 2026-10-09 (later): LP-1 webhook proof
- Stripe to prod webhook proven: `stripe trigger checkout.session.completed` from the Stripe Workbench shell (sandbox) reached stripe-webhook, signature verified, one `stripe_events` row (`evt_1UOWSyL4WU0kwuiFTRgw9ovT`), correctly ignored (no `metadata.type`).
- Workbench shell rejects `--override` flags on `stripe trigger`, so it cannot send a session with our metadata. A fulfilled purchase needs a real Checkout session from our app.
- Found: CSP `frame-src` blocked `https://js.stripe.com` on every page (console error on the storefront). Fixed in this PR with a header test.
- Agents may not type card numbers, test cards included, on non-local pages, so the Checkout card step stays with the maintainer (about 20 seconds).

## 2026-10-09 (later): LP-2 booking page live (#90)
- #87 (example names) and #89 (CSP allows Stripe.js frames) merged.
- 00038: `studios.page_live`. Storefront, public schedule, guest booking lookup, free-class booking and visit tracking serve a studio by slug only when its page is live; `discoverable` only adds it to Discover. Trigger: listing turns the page on, turning the page off unlists. Backfill: listed studios keep a live page. Tests LIVE-01..08 (fail without the migration).
- Settings: "Booking page live", "List on Tandava Discover" and "Guest booking" now sit on the General tab (were under Branding). Onboarding launch step: "Publish my booking page", on by default; the onboarding function saves it.
- Prod after merge, in this order: the maintainer runs `scripts/db/prod/apply-00038.sql`; then redeploy `onboarding`, `analytics-session` and `run-automations` via Supabase MCP (they read `page_live`, which does not exist before the SQL).

## 2026-10-09 (later): LP-6 Settings shows only what saves
- Live studios no longer see the Locations, Notifications and SEO tabs or the logo upload (they only toasted "saved"; the SEO tab showed a fake sitemap URL). The demo keeps them. `showSettingsTab` is unit-tested.
- Billing tab (live) shows payout status from `stripe-connect`: ready only when Stripe has `charges_enabled` (what checkout requires), "Stripe review" when details are in but payments are not on yet ("Finish in Stripe" resumes onboarding), and "Open Stripe" goes to the owner's Stripe dashboard (Standard accounts).

## 2026-10-09 (later): LP-3 owner and student landing
- Both manage layouts show the studio the signed-in user manages (owner/admin, `get_my_admin_studio`), not "Tandava Yoga" or "Oxatl Yoga"; demo mode (including a demo build with backend variables) keeps the sample studio and the sample "5" on the bell.
- Signed-in students (and owners before their studio exists) land on /discover instead of /schedule, which still shows Oxatl sample data (LP-4).
- Owners already land on /manage: `get_my_effective_role` reads studio_staff, so the earlier /schedule landing was before onboarding created the studio.

## 2026-10-09 (later): LP-4a My Schedule on real bookings
- 00039 `get_my_bookings()`: the caller's own bookings with class, studio, room, location and teacher names (SECURITY DEFINER, authenticated only). Tests MYB-01..03.
- /my-schedule (live) lists real upcoming and past bookings in the studio's timezone, with the late-cancel deadline; Cancel calls `cancel_booking`. Demo keeps the sample list. Page is noindex.
- Found: /account showed a made-up profile ("Sarah Chen"), membership and pack to real users, and its Save buttons only toasted. LP-4b in the same PR: live /account shows the person's real profile (saves to `profiles`, own row only, PROF-01) and their memberships and class packs across studios from 00040 `get_my_entitlements()` (ENT-01..03), with "Manage billing" (Stripe portal) on Stripe-billed memberships. Preferences and saved cards have no backing store, so the live page does not show them. Demo keeps the sample account.
- Prod after merge: the maintainer runs `scripts/db/prod/apply-00039-00040.sql` (independent of 00038).

## 2026-10-09 (later): LP-14 funnel sink
- `setFunnelSink` wired in main.tsx: student funnel events (discover_viewed, class_opened, checkout_started, booking_completed...) go to PostHog's capture endpoint over plain fetch (no SDK) when `VITE_POSTHOG_KEY` is set, with the anonymous attribution visitor id. Without a key they are dropped. `.env.example` documents it.
- Open: the maintainer creates a PostHog project (https://us.posthog.com/signup, the operator account), then the project API key is set as `VITE_POSTHOG_KEY` in Vercel (Production and Preview).

## 2026-10-09 (later): LP-8 advisor warnings
- Security advisor on prod: 21 "Function Search Path Mutable", 13 anon and 28 authenticated "SECURITY DEFINER executable", 1 "Leaked password protection disabled".
- 00041 pins search_path on the 21 functions, revokes EXECUTE on SECURITY DEFINER trigger functions (Postgres checks it only at CREATE TRIGGER), and makes book_free_class signed-in only. HARD-01..03 fail without it.
- Kept by design (reasons in the migration): RLS helper functions (policies call them for every role), the public read RPCs, the authenticated booking RPCs.
- Open: the maintainer turns on leaked password protection in Supabase Auth (same page as the Turnstile secret).

## 2026-10-09 (later): LP-5 owners edit classes, prices and schedule
- 00039, 00040 and 00041 confirmed on prod (read-only check): `get_my_bookings`, `get_my_entitlements` present, `book_free_class` signed-in only.
- Found: after onboarding nothing could change. /manage/offerings and /manage/schedule showed sample data, and offerings, class_pack_types, membership_types and schedule_rules had read policies only.
- 00042: owner/admin INSERT and UPDATE policies (no DELETE, "Off" keeps history), value checks, studio_id fixed, rules must use their own studio's class, location and staff, class length/capacity/off reach scheduled classes (capacity also reaches booked classes, never below bookings), `get_studio_staff_names` for the teacher picker. Tests CAT-01..12 (fail without the migration).
- Live pages: "Classes and pricing" (classes, packs, memberships) and "Weekly schedule". Prices apply at the next checkout (checkout reads the rows). Booked classes keep their time and teacher when a rule changes.
- Codex P1s fixed: checkout refuses packs and memberships turned off; packs and memberships are fulfilled with the terms shown at checkout (metadata), and a membership's billing and class limit lock once someone has joined (CAT-13, CAT-14). Turning a class off unschedules it; classes people already booked still run and stay bookable.
- Prod after merge: the maintainer runs `scripts/db/prod/apply-00042.sql`, then redeploy stripe-checkout and onboarding. Second Codex round: a capacity change applies exactly to booked classes too (people stay booked, the class shows full) and is refused while it would strand a seat being paid for, counted after locking each class, nobody can change an existing membership's billing or class limit (the onboarding pricing step updates only name and price of its starter plan and says where to add a new plan otherwise; it now reports pack and membership save errors), overnight classes keep their length, a capacity raise promotes the waitlist first (CAT-15..19); a length change also reaches booked classes, start unchanged (CAT-20); turning a class off also cancels its unbooked one-off classes (CAT-21) and waits while a seat is being paid for (CAT-22), and an owner moving or removing a weekly class waits the same way (CAT-23). New rules cannot use a closed location (CAT-24). Onboarding records the starter pack and plan it created (backfilled) and validates values and membership terms before any write.

## 2026-10-10: LP-5 live on prod, LP-9 policies
- #96 merged. 00042 applied to prod by the maintainer (SQL editor). Verified read-only: 8 owner/admin write policies, starter_* columns on studio_onboarding (backfilled for the test studio), 6 functions and 4 triggers, `get_studio_staff_names` not callable by anon, fulfillment reads checkout terms. Redeployed `stripe-checkout` v6 and `onboarding` v7 (both 401 without auth).
- Captcha (Turnstile) is on in Supabase Auth; a password sign-in without a token returns `captcha_failed`.
- LP-9: Terms, Privacy and Refund Policy pages (operator Purafield Studio, contact hello@purafieldstudio.com, Texas law). Sign-up linked to /terms and /waiver, neither of which existed; it now links Terms and Privacy. Checkout entry points show what the buyer agrees to. The app footer no longer says "Oxatl Yoga" outside the demo.
- Refund defaults the maintainer should confirm: 2-hour cancellation window unless the studio sets one; unused packs refundable within 14 days; no partial membership refunds.


## 2026-10-18: teacher schedule and attendance (local implementation)
- Baseline reconciled to remote main 7353a2a; obsolete launch-v1 checkout left untouched. Member cancellation failure/retry regression committed locally (82c613e).
- /teach and /teach/schedule now use assigned classes and roster RPCs for live sessions; demo retains existing sample screens. Live unsupported teacher routes show an explicit unavailable page, and no fake studio name, qualification or notification count is shown.
- Scope follows ROLE_ACCESS_CONTROL teacher own-schedule/own-roster/own-check-in and PRD-001 two-week default; earnings/substitution remain deferred. New DataProvider methods: getMyTeachingClasses, getTeachingRoster, checkInTeachingBooking. Narrow 00044 read RPCs require current assignment plus active teacher/owner/admin staff in the same studio. Roster returns only booking ID, display name and status. The check-in wrapper locks the class before assignment validation, then delegates to existing check_in_booking for status, cancellation and time-window enforcement. Existing general staff check-in permissions are unchanged.
- UI records attendance only after matching booking ID and checked_in response, prevents concurrent clicks, disables roster dismissal during writes, refreshes after ambiguous failures and offers explicit roster refresh. Waitlisted people cannot be checked in from the portal; attendance undo, substitution, payroll and bulk attendance are outside this slice.
- Added browser coverage for failed/successful check-in, duplicate clicks, persisted roster refresh, lost response recovery, schedule/roster errors, direct navigation to unavailable features and student route denial without teacher RPC requests.
- Added SQL TEACH-01..15 (assignment, same/cross-studio denial, disabled/unexpected roles, anon denial, time window, duplicate attendance, cancelled class). Included in test runner. **SQL tests NOT EXECUTED locally:** no PostgreSQL server installed/running. Migration00044 NOT APPLIED to any hosted database. Deployment is blocked on a clean database test run and explicit deployment authorization; mocks do not prove production RLS/function execution.
- Validation: TypeScript passed; 526 application tests and 32 script tests passed; final full browser suite 23/23 passed with 2 workers, including 390×844 mobile attendance and desktop recovery/sign-out. Earlier 5-worker run had one existing owner cancellation follow-up failure; focused 12/12 and final 23/23 reruns passed without modifying that flow. Production build/postbuild passed through E2E setup. Sign-out now waits for the backend and reports failures rather than navigating on an unconfirmed logout.

## 2026-10-18: upstream and hosted reconciliation (read-only)
- Fetched upstream: main still7353a2a; no open PRs. Local82c613e and209778a remain unpushed. GitHub's Vercel status is success for deployment HrDS9DXSLc6xvqZfgxUhi7s1jaW8. Public /teach serves HTTP200 SPA shell (main--tUT3jD_.js); authenticated teacher behavior cannot be inferred from that shell.
- Supabase CLI function inventory for tandava-prod returned403 (connected account lacks privileges). No source download, secret access or production query followed. Vercel connector403 and scoped CLI inspect could not resolve the deployment; GitHub/public HTTP evidence is available, direct deployment metadata remains unavailable.
- Latest Stripe smoke39131170968 (Oct18) still fails: Missing SUPABASE_SERVICE_ROLE_KEY. No dispatch or credentials configured.
- Prepared TEACHER_ROLLOUT.md, exact transactional apply-00044.sql bundle, and read-only verify-00043-00044.sql. Migration00043/function deployment status remains unverified;00044 is local only. Full SQL validation and explicit rollout approval remain required.

## 2026-10-18: database and PR validation completed
- PostgreSQL16 installed after explicit approval. Fresh isolated Tandava cluster applied every migration through00044 and completed the full SQL suite:251 PASS lines, including TEACH-01..15, payment/refund/idempotency tests, attribution39 blocks, last-seat and last-credit races. Temporary socket-only server stopped and data removed.
- Initial combined cross-app runner produced a false PAY-01 failure: an earlier test created cluster-global service_role without BYPASSRLS; Tandava's stub preserved it on duplicate-object. Separate fresh clusters per app restore the intended test environment without changing role permissions. No production/payment-code defect was found, and the temporary diagnostic change was reverted.
- PR100 CI run39176946297 passed all four jobs: migrations+SQL, Edge Functions typecheck, browser E2E, and web typecheck/lint/test/build. Local and CI database gates are now complete; prior notes that SQL was unexecuted describe earlier state. No hosted migration or deployment has been performed.


## 2026-10-19: cancellation and assigned-teacher release deployed

- PR100 merged at `d694b2ba65040a313fbeea5811c8fa7a25c90dbf` (2026-10-19 01:56:18 UTC). All premerge CI checks green at `0245c75a1fc4d88013503a3180d68936c17cb22e`; no review comments returned. CI run39177214808 includes app/build, database, edge and browser checks. Local evidence:526 app,32 script,23 browser tests and251 SQL PASS assertions.
- Verified owner browser identity: the operator account, Purafield Studio FREE organization `<org-id>`, project `tandava-prod` / `<project-ref>`. A personal Supabase CLI login is the wrong account; use the authorized owner session.
- Applied exact reviewed 00043 and00044 bundles together in one transaction. Dashboard reported success. Receipt: https://supabase.com/dashboard/project/<project-ref>/sql/0fde39c9-f9f5-4308-81cf-a1025333d623 . Postcheck: both new tables RLS=true with one policy each; all8 expected RPCs present with pinned search_path, anon execute=false. Reconciliation remains service-only (authenticated=false); intended caller RPCs authenticated=true.
- Deployed bundled `cancel-class` with JWT verification ON and `stripe-webhook` with existing JWT OFF/signature verification preserved. Retrieved editor contents after navigation/reload exactly matched deployed bundles. Anonymous empty request: cancel-class401 missing authorization; unsigned webhook400 missing stripe-signature. No cancellation, refund, payment or email invocation used for verification.
- GitHub Production deployment7163945179 reports success for the merge SHA: https://tandava-kc9hm1dx2-<vercel-team>.vercel.app . https://tandavastudio.com landing rendered; unauthenticated /teach redirected to /auth/login. Real signed-in role journeys were not exercised in this release.
- Stripe event additions are **pending owner Stripe login**, not an access denial. Supabase login does not authenticate Stripe. Verify Purafield Studio sandbox `acct_1UNlJxL4WU0kwuiF` visibly, then add refund.updated/refund.failed/charge.refund.updated to the existing Your-account destination only; preserve other subscriptions and Connect endpoint. No live-mode changes authorized or made.
- Rollback: preserve new queue tables/records and revert affected frontend/functions as needed. 00043 replaces fulfillment/waitlist functions, so it is not entirely additive. Reverting code does not undo later real cancellations/refunds.
- Canonical launch plan remains PRD-launch-v1 + BACKLOG + this log. STORE-APPS already defines member `com.tandava.app` and Studio `com.tandava.studio`; hosted-v1 native exclusion means a later release, not cancellation of that plan. Store-ready native builds/screenshots/walkthroughs are not yet demonstrated.


### October20 Bali submission target: native candidate inventory

The maintainer authorized pursuing both passing store submissions by October20 Bali, including fixes/testing/capture preparation. Targeted existing-credential Apple API GETs on October19: `/v1/apps?filter[bundleId]=com.tandava.app` and `com.tandava.studio` both returned empty data; corresponding `/v1/bundleIds` queries returned registered resources WJF8DWPMZW/Q29237U4L4. No app/version/build IDs exist in this account for those two bundles. Local primary and two alternate Tandava checkouts lack ios/android/Capacitor configs. No credentials printed/changed; no native builds, store writes, submissions or paid calls performed. Updated existing STORE-APPS critical path and backlog deadline; do not infer candidate availability from unrelated cross-app historical build counts.

### 2026-10-19 — Two native app source foundations and privacy remediation (local)

Generated distinct Capacitor iOS projects for the already-decided member and Studio
apps; native email-only auth, role entry, sharing and offline status added. Query
caches now clear across auth identity transitions, stale profile results are
rejected, and Sentry replay/email identification are removed. Native ambiguous
checkout is blocked pending catalog/payment review. Deletion initiation added
behind a default-off flag with a local-only migration and operational runbook.
Focused tests: 11 native-routing/cache/deletion unit cases passed; deletion agent's
full disposable PostgreSQL suite passed including nine authorization/retention
cases. No signed archive, device acceptance, ASC candidate, or deployed deletion
is claimed. See `docs/app-store/STORE-APPS.md` for the updated release gates.

Configured unsigned member and Studio iOS simulator compilations subsequently
passed at source `12c9e538`; exact artifact hashes and detailed test scope are in
`docs/app-store/STORE-APPS.md`. User-approved Xcode component installation briefly
restored simulator discovery/boot, but installation/launch failed with a missing
CoreSimulatorUtilities library; install outcome is uncertain and launch not
verified. No role/device acceptance, submission or production deletion is claimed.


## 2026-10-21: two-app launch integration and hardening (local)

The maintainer confirmed the open-source plus first-party hosted model and the endpoint
of both Member and Studio apps submitted for review after acceptance. Current
release direction and remaining priorities are in PRD-launch-v1 and BACKLOG.
The original `tandava` checkout and its unrelated files were preserved.

### Candidate and changes

- Isolated worktree: `tandava-app-store`, branch `codex/app-store-excellence`.
  Integrated main `c982696`, native PR #102 (`4aea122`) and scoped-grant PR #106
  (`6c5375b`) locally. Remote PRs remain unmerged. Existing migration 00045 stays
  historical, scoped grants use 00046, and native deletion migrations use
  00047–00049; the combined SQL runner retains every suite.
- Endpoint hardening rejects offsite return URLs after URL parsing, inactive
  staff actions, and generic email/SMS/push calls without the service credential.
  Member imports no longer overwrite a shared existing profile from another
  studio. These are synthetic reproductions and local fixes, not evidence of
  a production exploit or completed rollout. Existing external consumers of
  generic notification endpoints need inventory before deployment.
- Existing-member express booking now uses a registered email template and a
  working sign-in link that preserves the selected class. Removed an unused
  continuation token and unsupported expiry claim. Failed email delivery remains
  a neutral response rather than exposing account existence.
- Member booking distinguishes confirmed, waitlisted and unverified responses.
  Waitlists do not create a confirmed calendar entry. Failures stay retryable,
  My Schedule provides a verification path, and duplicate/stale actions are
  guarded before requests and after responses. Account/class changes remount
  the panel so an old success cannot appear on a new class.
- Studio sign-out now waits for the backend, reports failure and supports retry.
  Phone setup steps have visible names; mobile navigation is a scrollable modal
  with named controls and focus handling. Live Student View opens Discover.
  Removed the inert notification bell and unsupported logo-upload control.
  Timezones are searchable globally, including Bali/Asia-Makassar, with the
  stored value taking precedence over the device default.
- Native confirmation/reset emails use a hosted HTTPS origin instead of the
  app-local origin. In-app launch routing uses the router and consumes the cold
  launch once per runtime, including auth-boundary remounts. Email copy explains
  the current browser-to-app return. No universal-link setup is implied.
- Privacy monitoring copy now describes the account identifier and disabled
  screen replay. CI checks all 14 maintained edge handlers, including push.
- At the maintainer's request, drafted the hosted deletion policy and operating workflow
  in ACCOUNT-DELETION. It preserves the existing 30-day promise, distinguishes
  lawful retention from completed erasure, and lists owner/backup, retention
  schedule and processor/backup decisions. It is **unapproved and disabled**.

### Verification and limits

- Integrated baseline: 555 application tests, 46 script tests, TypeScript and
  production build passed. The fresh socket-only PostgreSQL rehearsal applied
  all 49 migrations and produced 822 PASS assertions across the combined SQL
  suites; no failures. Temporary database server stopped. Evidence:
  `/tmp/tandava-security-db.gQCTU9/tests.log`. No hosted database was changed.
- Changed handlers: authorization, inactive-role, redirect, import and continuation
  regressions passed. Defects were reproduced against the original source before
  trusting the fixes. All 14 edge handlers pass the full Deno check.
- Final focused browser checks: **7/7 member booking and 4/4 studio navigation/setup**
  passed in actual Chromium with mocked Supabase responses. They cover response
  failures, retries, reopening, waitlists, mobile overflow/navigation, timezone
  persistence and sign-out denial/recovery. They do not prove hosted permissions
  or actual payment delivery.
- Booking lifetime unit checks: **4/4 pass**, and all four fail against the original
  panel for the intended reasons (post-unmount writes, stale success, duplicate
  requests). Native link/lifecycle checks: **12/12 pass**. Timezone helpers: **3/3 pass**.
- Full application TypeScript and final production build/postbuild passed. The
  new booking lifetime test file was added after that typecheck started; privacy
  wording and timezone search aliases changed after the build read those modules.
  Exact final revision coverage therefore still requires CI. Changed-source lint
  and diff checks pass.
- Before/after phone and desktop setup captures were inspected; named steps,
  stacked fields and reachable mobile Settings are verified at this layer.
  Evidence: `/tmp/tandava-design-evidence/`. These use synthetic test accounts,
  are design-review evidence, and are not App Store screenshots or device QA.

### Isolated payment test repair

- `9ed3f36` removes direct financial-table REST inspection/cleanup from the smoke
  runner. Runtime permissions stay restricted. Fixed parameterized SQL exists
  only in the disposable local test adapter; no public RPC or migration was added.
- The runner requires loopback HTTP and database targets, an explicit disposable
  database marker and scoped service-role grants. Unsafe targets fail before any
  authentication/provider request; redirects are refused and cleanup failures
  fail the run. Existing fulfillment, replay and refund assertions are retained.
- Focused tests: 37 passed, with one optional real-SQL case skipped in the ordinary
  run. Separate PostgreSQL 16 integration: 4/4 passed, including that SQL case,
  unrelated-row preservation and quoted-input safety. The synthetic cluster was
  stopped. The old harness fails the new permission/isolation cases. Lint, YAML,
  shell syntax and diff checks passed. The actual imported push module also
  exposes both expected runtime functions; no push was sent.
- The scheduled workflow retains its schedule and protected environment but does
  not yet provision the required local Supabase fixture. It now has an explicit
  preflight and matching local-fixture input references. No credentials were set.
  Provisioning the disposable candidate backend is an engineering prerequisite;
  privately providing sandbox credentials is a separate owner/access prerequisite.
  This work is not hosted checkout, card acceptance or Stripe webhook-delivery proof.

### External state and next acceptance

- Latest checked Stripe smoke run `39438453726` (October 20, main `c982696`) failed
  before network/payment work: `Missing SUPABASE_SERVICE_ROLE_KEY`. Empty test
  configuration is not proof of a customer payment outage. No dispatch, secret
  change or provider payment was performed. The old harness also assumed financial
  table access intentionally removed by scoped grants; see the isolated harness
  follow-up before enabling it.
- October 21 Apple API GETs succeeded and returned zero app records for both
  `com.tandava.app` and `com.tandava.studio`. App Store Connect browser control
  timed out; actual website login state is unknown. No records were created.
- Existing signed Member and Studio 1.0(3) archives remain source `270a0a1`, not
  this integration. Earlier simulator evidence belongs to 1.0(2). No current
  candidate was built natively, uploaded, physically accepted or submitted.
- Complete deletion, native purchase classification/return, real reviewer
  identities and reachable studio page, hosted payment proof, authentic candidate
  assets and accurate declarations remain release blockers. Universal links are
  unconfigured. Onboarding currencies remain limited and some advanced studio
  routes need a real-data completeness audit; full-featured/global readiness is
  not established by this pass.
- No production deployment, real customer-data mutation, customer message,
  payment, remote merge or App Review submission occurred in this work.

### PR and CI receipt

[Draft PR #109](https://github.com/TaylorONeal/tandava/pull/109) is open; it is not
merged or ready for store submission. CI run
[39535005842](https://github.com/TaylorONeal/tandava/actions/runs/39535005842) passed
all four jobs at source `714bc70b9efffc2a6ce6d9ffa2be26941c7fe40a`:

- 591 application tests passed; 53 script tests passed, with the optional real-SQL
  adapter case skipped in that script run (separate local SQL integration passed).
- 36/36 browser cases passed, including the new booking and Studio cases.
- All migration/SQL tests passed with 822 PASS assertions.
- TypeScript, lint, production build/postbuild and all 14 edge checks passed.

Vercel reports the PR preview deployed successfully; this does not establish
authenticated hosted acceptance or production deployment. PR review-thread lookup
returned no threads, which is not an independent review approval. No merge was
requested. This follow-up changes documentation only; it does not change the
product source covered by the CI receipt.

Additional purchase audit: TypeScript declares delivery-mode fields, but the
actual occurrence/catalog migrations do not persist that classification. Packs
and memberships can cover all current/future offerings without a physical-only
redemption contract. Location presence is insufficient. A first-release sales
scope decision is pending the maintainer's answer; persist and enforce the chosen scope
server-side before enabling native checkout, and verify browser return against
the server's actual booking state. The existing block remains in place.

### Final readback and store access

The documentation-only follow-up `9d200d5` also passed every check in CI run
[39535418387](https://github.com/TaylorONeal/tandava/actions/runs/39535418387); the
product source is unchanged from the earlier passing receipt. The PR remains
draft and unmerged.

After local checks finished, one bounded App Store Connect retry restored browser
control. Apple’s login page stayed on a spinner with an empty sign-in iframe,
including after one reload and a wait for the form. No authenticated account,
app list, record creation or submission was reached. Account access is therefore
unverified; the current blocker is the unusable Apple sign-in screen, replacing
the earlier control timeout. The complete isolated Supabase smoke fixture also
remains unprovisioned; no Docker runtime was found on PATH or at the standard Mac
application location. No runtime installation or provider configuration occurred.


## 2026-11-05: approved physical-service scope and source implementation

The maintainer accepted in-person drop-ins, class packs and memberships for both apps,
with paid digital/mixed products deferred, and accepted the 30-day deletion policy
and operator-assisted workflow. Legal retention durations, processor/backup facts,
a staffed backup and complete deletion fulfillment remain prerequisites.

The isolated continuation of `codex/app-store-excellence` reconciled main
`0e45ab9` in merge `8b525ba`. Email retains upstream internal-secret and active-staff
callers, rejects inactive staff and keeps raw messages internal. The primary clone
and the earlier integration worktree were preserved.

New source adds migration 50: explicit immutable catalog format, checkout-time
entitlement snapshots, physical-only pack/membership redemption and public format
labels. Legacy products remain unknown. Native checkout uses a separate endpoint,
forces hosted return pages and keeps native/member/studio idempotency separate
while preserving web keys. Both projects register checkout-only return schemes and
the official Browser plugin. Return signals refresh server data and never claim
payment. Owner phone forms explain permanent format and member/Stripe copy states
physical-only terms. Native payment enablement remains false by default.

Validation on this working source: 624 application tests, 53 script tests (one
optional integration test skipped), all 39 mocked browser checks, full local SQL
suite including 15 new scope assertions, TypeScript, lint and all 15 edge entry
points passed. The new checkout tests first failed against the unguarded handler
(10 failures), then passed with enforcement. The first browser attempt could not
launch the missing bundled Chromium; rerunning in isolated installed Chrome
profiles passed. Local-only PostgreSQL was used; no hosted SQL or customer data.
Both native web bundles compile and Capacitor synchronizes Browser 8.0.5. These
compile fixtures have no configured hosted backend and are not release candidates.
Unsigned iOS compile results follow separately; no new signing, install or upload.

Next: complete source review, fix the sole-owner deletion initiation barrier, then
finish the remaining deletion/operations and billing-management gates. Hosted
migration/deployment, classified synthetic inventory, actual Stripe delivery and
both signed iPhone journeys are still NOT RUN for this source. October Apple
access/artifact observations are carried forward only; no November store lookup
or submission is implied. PR #109 remains the owning draft; no remote merge.


### November 5 native compilation and sole-owner request repair

At source `b3dff7e`, Member and Studio Debug iOS Simulator builds both succeeded
with signing disabled after native bundle compilation and plugin synchronization.
These are compile fixtures without hosted configuration, not installed, signed or
reviewer-ready release candidates. No old 1.0(3) device result is promoted.

A focused regression reproduced the sole-owner request rejection before the fix.
Migration 51 accepts one idempotent pending request while retaining the ownership
inventory and fulfillment guards. The disabled deletion UI no longer instructs
users to cancel/transfer before requesting; it shows a receipt-based 30-day date
and distinguishes a request from completed deletion. Six adapter/deadline tests
and all focused initiation/review/execution SQL checks pass. Full transfer/closure,
Auth, storage, processor, backup and retention fulfillment remain incomplete;
the deletion enablement switch remains off.


### November 5 billing and live member path repairs

New native billing source requires the selected owned physical membership and an
explicit Stripe configuration with cancellation enabled and subscription updates
disabled. Missing, inactive or unsafe configuration refuses to open a session;
there is no fallback to the unrestricted web portal. The member account now sends
the selected membership ID, fixing the previous newest-at-studio selection. Billing
opens in the native browser and returns to Account for server refresh, never a
client-asserted cancellation. No Stripe configuration was created or changed.

Live member screens now use Tandava branding and supported navigation, without the
sample notification badge. Demo-only member routes redirect to discovery in live
mode. Native unsigned booking preserves the selected class through sign-in instead
of collecting details for a blocked guest endpoint. Member sign-out failures now
show a retryable error. Endpoint errors retain concise server explanations.

Regression evidence: native portal tests produced 9 failures before enforcement;
all 10 now pass. Three live-navigation/sign-out browser cases failed on the original
source and pass after repair. Latest full local results: 639 application tests,
53 script tests with the optional integration case skipped, 43 browser checks;
TypeScript/lint/16 edge checks and the web build pass. Full SQL passed after migration
50; migration 51 additionally passed focused initiation/review/execution checks.
Phone member-navigation and checkout-return captures use synthetic fixtures; they
are design evidence, not store assets or physical acceptance. Native compile proof
remains at `b3dff7e` for the unchanged plugin projects, not a new signed candidate.


### November 5 staff email isolation

The handler now binds staff messages to an active role in the requested studio
and an exact linked member address; staff cannot send auth-link/raw templates or
override the reply-to/app destination. Shared templates escape HTML content and
validate action URLs. Internal callers remain supported. No provider messages
were sent; there is no evidence of live exploitation. External staff consumers
need contract verification before deployment.

The new boundary tests first failed against the prior handler; all five template
safety tests also failed before repair. Latest local checks pass: 657 application
tests, 53 script tests (one optional integration skipped), TypeScript, lint, web
build and all 16 edge entry points. The edge compiler caught an overly generic
client type during this change; corrected before commit. Browser/SQL evidence is
carried forward because this slice changes neither layer. At `1595aed`, all six
GitHub checks pass, including the full migration/SQL and 43-case browser jobs.


### November 5 live Studio surface and CSV import

The route audit found that live management still rendered fixture customers,
revenue, attendance, retail inventory and campaigns. A phone baseline confirmed
the fabricated dashboard totals/alerts. Live management now has an explicit
supported-route boundary, permission-filtered navigation and a dashboard that
uses the actual studio with schedule/pricing/share/settings actions. Unsupported
deep links show an unavailable state and dashboard return. Explicit demo screens
remain. This narrows the honest first-release surface; deferred CRM, reports,
events and retail tools are not implemented or claimed complete.

The import journey exposed a real upload crash: the column selector's empty
option was invalid. A non-empty Skip sentinel repairs it. A separate regression
then reproduced the false success after a failed import. Live import now sends
the displayed studio ID, requires a valid server result, returns to preview on
failure and reports confirmed counts. Only member import is offered. Sample
history is demo-only; demo validation never dispatches a member import.

Five Studio boundary tests failed before correction. The import test first
reproduced the upload crash, then separately failed on missing retry after the
failed request with only the selector fix applied. Final local source passes
657 application tests, 53 script tests (one optional integration skipped),
TypeScript/lint/build and all 50 browser tests. New coverage includes missing
studio, failed load/retry, phone/desktop navigation, unsupported direct links,
CSV mapping, service failure, missing result and successful retry. Phone and
desktop dashboard captures were visually inspected using synthetic data.
Unchanged edge/SQL evidence is carried forward from the preceding security
revision/CI; this slice does not change those layers. No hosted deployment or
new native-device acceptance occurred.

Remaining release prerequisites are recorded in BACKLOG: complete deletion
fulfillment/validated retention/provider inventory; reviewed source integration
and hosted rollout; classified pilot catalog/safe Stripe configuration; real
payment delivery and authenticated Member/Studio device journeys; current Apple
records and final accurate assets. The narrower supported Studio surface must
be reflected in listings and reviewer material.

A final phone check measured import overflow at 548px on a 390px viewport.
Wrapping the step indicator and stacking column mappings fixed it; focused
dashboard/import checks, TypeScript/lint and the rebuilt browser bundle pass.
The final phone mapping and settled desktop dashboard were visually inspected.
The full 50-case result above precedes this layout-only adjustment; only affected
journeys were rerun locally. CI will test the final commit in full.


### November 5 external access boundary

After source `a64de06` was pushed to draft PR #109, the browser opened the exact
Supabase project URL and was redirected to sign-in. No Supabase/Stripe connector
is exposed in this session. Hosted schema, backup/processor settings and deletion
inventory therefore remain unverified. A precise sign-in handoff was presented
for the Purafield Studio project; no credentials were requested in chat or entered.
App Store Connect also redirected to login; its Apple-account form now renders,
but no authenticated app list was obtained. The old zero-record API result is
historical, not a fresh assertion that records are absent. No settings changed.

At this checkpoint, code revision `a64de06` has passing cloud unit/build, edge,
migration/SQL and repository checks; the cloud browser job was still installing
Chromium. Local 50-case browser proof and the focused final phone checks are
recorded above. No independent PR review has been posted. The isolated local
PostgreSQL test process was stopped cleanly. No continuous-release automation
was created; the separate existing Stripe smoke schedule is not a continuation
of this work. The next dependent action is authenticated read-only hosted
inspection, followed by the retained deletion/provider/native acceptance gates.


## 2026-11-05: Studio phase 1 scope and scan-to-check-in (stacked on #109)

Scope and gap list: [STUDIO-PHASE-1.md](../app-store/STUDIO-PHASE-1.md). Studio ships
first because it sells nothing, so the payment gate does not hold its review.

New: migration 00052 `check_in_with_pass`, member check-in pass QR in My Schedule,
Studio-only `/scan` with the official barcode scanner and haptics, per-app
`includePlugins`, camera usage string (Studio only), export-compliance key in both
apps, Studio iPhone-only for 1.0. Local results: full SQL suite (SCAN-01..13 new),
668 application tests, 53 script tests, typecheck, lint and web build pass. Capacitor
sync ran on Linux; Xcode package resolution, a signed build, the mocked browser checks
and any device scan are NOT RUN from this session. No hosted change.

## 2026-11-06: Studio 1.0 is sign-in only (the maintainer's decision)

The Studio app no longer offers sign-up: no link on sign-in, `/auth/register`
redirects to sign-in, and the email sign-up call refuses in the Studio build
(`allowsSignUp`). Web and member app unchanged. Deletion fulfillment is no longer a
Studio blocker. Decisions table added to [STUDIO-PHASE-1.md](../app-store/STUDIO-PHASE-1.md);
lessons in [LESSONS_LEARNED.md](../ai-agents/LESSONS_LEARNED.md). Local typecheck,
669 application tests and a Studio web build pass. Still waiting on the maintainer's yes:
migrations 00050 to 00052 on tandava-prod (org Purafield Studio, id
`<project-ref>`), review studio seeding, submission.

## 2026-11-06: migration 00052 on tandava-prod

The maintainer said yes to 00050 to 00052. A read-only check found prod at 00044: 00045
(superseded) and 00046 to 00051 were never applied, and they exist only on PR #113.
00051 needs 00047, and 00046 (runtime grants) is marked review-required, so only
00052 (scan check-in, depends on nothing after 00044) was applied, through the SQL
editor with `scripts/db/prod/apply-00052.sql` after a rehearsal on a local database
built through 00044. Verified: function present, security definer, authenticated
can execute, anon cannot. The review seed also runs cleanly on a 00044 schema.
Still not on prod: 00046 to 00051. Nothing records applied migrations on prod, so
check the schema, not a tracking table.

## 2026-11-07 to 2026-11-24: merged since the last entry (catch-up, written Nov 27)

Store state: Tandava Studio iOS 1.0 (build 8) Waiting for Review since Nov 18; Android
1.0 live on Google Play since Nov 19. Review studio reseeded Nov 18 (check-in class open
until Dec 9). Member app paused (Nov 11 decision: members stay on the web).

- Release prep: #109 (secure purchases, deletion requests), #121 (captcha sign-in, payout
  setup hidden), #122 (listing and Play package), #124 (Smart App Banner, behind the switch),
  #126 (Codemagic TestFlight upload and ASC jobs), #128 (Android `.dev` ID for sideloads),
  #142 (R8 and edge-to-edge; ships in the next AAB).
- Site: #117 and #119 (redesign, landing pages), #120 (analytics gate, GA4, Vercel
  Analytics), #140 and #141 (vercel.app hosts redirect), #144 and #146 (studio directory).
- Security: #132 (personal details out of the public repo), #133 and #145 (import and
  staff invites can't claim existing accounts), #135 and #136 (secret scan), #137 (email
  function staff route), #138 (Dependabot updates).
- Team: #143 (owners add staff any time). Agents: #131 (tool-neutral instructions).

## 2026-11-27: beta pricing and hosted vs open source

- LP-10 decided by the maintainer: hosted beta price $29 a month per location, no
  platform cut, about half the Mindbody, Arketa and Momence average
  ([PRICING-BETA.md](PRICING-BETA.md)). Copy from one `BETA_PRICE` constant.
- Canonical [HOSTED_AND_OPEN_SOURCE.md](../HOSTED_AND_OPEN_SOURCE.md): what hosted adds,
  live versus demo screens (`liveStudioRoutes`). README and `/open-source` aligned.
- Closed stale drafts #123 and #130. The live App Store Connect text from #123 is in #147.
- Local: typecheck, 758 tests, hosted build pass. `test:db` not run (no SQL change).
- Open: Android AAB with #142 (Codemagic, the maintainer's click); LP-1 money proof
  (the maintainer types the test card); 00046 to 00051 on prod still undecided.

## 2026-12-26: studio directory linked with Where Yoga (#175)

- 64 studios are on both `/studios` and whereyoga.com. Each open one links to its page
  there, and Where Yoga links back.
- The monthly directory refresh rereads the shared list from whereyoga.com and keeps the
  last good copy if that fails.
- `/studios` pages are now counted by Vercel Web Analytics, not GA4.

## 2026-12-24: current state

Checked live on December 24 unless a line says otherwise.

- **Stores:** Tandava Studio 1.0 is live on the App Store (released December 1) and on
  Google Play. The Member app is still paused; members use the web.
- **Production database:** the `studios_stripe_fields_guard` trigger from 00054 is present
  and enabled on tandava-prod. The full 00054 verify script was not rerun.
- **Merged since November 27:** #153 (00054), #158 (bug template warns about fake-fix
  commands), #163 (competitor and loyalty plan), #164 (studio method docs), #165 (store
  badges, Studio on Android).
- **Open PRs:** #162 (fake-fix comment guard; checks pass, waiting on a decision about
  inline comments from forks) and #150 (draft: Android upload to Play internal testing,
  needs the `google_play` variable group in Codemagic).
- **Stripe smoke is not evidence yet.** The daily job has failed since November 8. It stops
  before checkout because `SMOKE_SUPABASE_URL` and `SMOKE_DATABASE_URL` are unset, by
  design, until a disposable local Supabase fixture exists. LP-1 and LP-1a stay open.
- **Directory:** the December 4 refresh pushed its branch but could not open a PR. The
  repo setting that blocked it is now on; the next scheduled run is January 3.

## 2026-12-02: migration 00054, studio Stripe fields guard (on prod, see December 24)

- Defense in depth for audit HIGH TANDAVA-ADMIN-STRIPE-01. 00046 fixed it with column
  grants only; 00054 adds the `studios_stripe_fields_guard` trigger so `stripe_account_id`,
  `stripe_charges_enabled` and `stripe_onboarding_complete` can change only as
  `service_role` or a BYPASSRLS/superuser role (migrations, definer RPCs such as
  `set_studio_charges_enabled`). Owners and admins are refused even if a grant comes back.
- Tests: `supabase/tests/032_stripe_guard.test.sql` re-opens the grant inside a
  transaction to prove the trigger holds alone (fails without 00054).
- Prod apply: `scripts/db/prod/APPLY-00054-RUNBOOK.md`. Read-only preflight on prod on
  Dec 2: `stop_reason` null. Seen on prod December 24.
## 2026-12-01: migration 00046 on tandava-prod (audit HIGH TANDAVA-ADMIN-STRIPE-01)

- A read-only schema check found prod at 00001-00044 plus 00047-00053 (00047-00051 and
  00053 had been applied since the Nov 6 entry). Only 00045 (superseded) and 00046 were
  missing.
- Applied 00046 with `scripts/db/prod/apply-00046.sql` after a prod-order rehearsal.
  Because prod runs 00046 after 00053, the bundle re-states 00053's grants that 00046's
  `REVOKE ALL` would otherwise remove (`audit_logs` and `class_occurrences.teacher_id`
  for `service_role`, used by team changes in the `onboarding` function).
- `verify-00046.sql`: all 16 checks true on prod. Authenticated and anon can no longer
  read or write the Stripe columns on `studios` or `profiles.email`; owner settings,
  profile edits and the server roles keep their grants.
- Still to do: the live admin PATCH test (needs a studio-admin identity; prod has no
  active admin staff today) and an owner settings save plus team change in the hosted app.
- Residual: the RLS policy "Owners and admins can update studios" is unchanged, so the
  protection is ACL-only. An owner-only column guard trigger is the follow-up.

## December 27 local release checks

- Refund lookup on 941fec8 plus 00057. PostgreSQL 16 passed 31 groups.
  PostgREST 16.5 passed 35 fixture checks including pending and failed
  intent selection and denied wildcard access. Local deployment rehearsal
  blocked partial grants, outstanding requests and repeat application.
  Six verification checks passed and rollback restored the original grants.
  See [rollout](../security/data-api-permissions.md#deploying-the-refund-lookup).
  Production rollout and provider acceptance remain separate.
- Billing portal on the same base. App and Edge type checks, build, 872
  unit tests and 79 script cases passed locally (one SQL integration skipped).
  Test-mode provider ownership, history, cancellation and device returns still
  need verification. See [portal rollout](../developer/stripe-setup.md#customer-portal).
- Combined local candidate. App and 16 Edge entry points typechecked. Lint,
  web build, 925 unit tests and 79 script tests passed. The optional SQL case
  also passed in the four-case disposable store suite. All 59 Chromium tests
  passed with mocked services. An intermittent discovery dialog dismissal
  failed before the keyboard fix, then passed ten consecutive checks.
  Member and Studio web assets built with local fixture settings and native
  physical payments off. No installed binary or device acceptance is implied.
- [Regression coverage](../testing/RELEASE-RISK-PLAN.md#synthetic-regression-checks-for-member-and-studio)
  includes billing selection, checkout return races, deletion receipts, Team,
  studio setup, payout status and member imports. Browser drafts without a
  verified account key stay untouched and are no longer auto-restored.
- Hold rollout for hosted payment proof, webhook delivery and reconciliation,
  provider and client compatibility, partial setup/import recovery, deletion
  operations, physical device checks and release approval. The isolated
  full-stack smoke workflow from #178 remains intact and needs a separate run.
- Review follow-up on #181. Reproduced an earlier admin assignment masking
  a later owner assignment and configured demo setup rendering blank.
  Setup and Team now resolve the active owner. The configured demo advanced
  without function requests. All 60 synthetic browser tests passed, along
  with app typecheck, lint, 925 unit tests and both native web asset builds.
