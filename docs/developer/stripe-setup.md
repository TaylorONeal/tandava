# Stripe Setup Guide (Developer)

## Architecture Overview

Tandava uses **Stripe Connect (Standard)** for payments:

```
┌─────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Member     │────▶│  Tandava App │────▶│  Stripe Checkout │
│  (browser)   │     │  (frontend)  │     │  (hosted page)   │
└─────────────┘     └──────┬───────┘     └────────┬────────┘
                           │                       │
                    Supabase Edge Function   Stripe webhook
                           │                       │
                    ┌──────▼───────┐     ┌────────▼────────┐
                    │   Supabase   │◀────│  stripe-webhook  │
                    │  (database)  │     │  (Edge Function) │
                    └──────────────┘     └─────────────────┘
```

- **Frontend** (`src/lib/stripe.ts`): Loads Stripe.js, calls Edge Functions for checkout/portal URLs
- **Edge Functions**: Create Stripe Checkout Sessions, Customer Portal sessions, handle webhooks
- **Stripe Connect**: Each studio links their own Stripe account — the platform never holds funds

## Setup Steps

### 1. Create a Stripe Account

1. Go to [dashboard.stripe.com](https://dashboard.stripe.com)
2. Create an account (or use existing)
3. Start in **test mode** (toggle in top-right)

### 2. Get API Keys

1. Go to **Developers → API keys**
2. Copy the **Publishable key** (`pk_test_...`)
3. Copy the **Secret key** (`sk_test_...`)

### 3. Configure Environment

Frontend (in `.env`):
```env
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_51abc...
```

Backend (Supabase secrets):
```bash
supabase secrets set STRIPE_SECRET_KEY=sk_test_51abc...
```

### 4. Set Up Webhooks

1. Go to **Developers → Webhooks** in Stripe Dashboard
2. Click **Add endpoint**
3. URL: `https://<your-supabase-ref>.supabase.co/functions/v1/stripe-webhook`
4. Select events:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
5. Copy the **Signing secret** (`whsec_...`)

```bash
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
```

### 5. Deploy the Webhook Function

```bash
supabase functions deploy stripe-webhook
```

### 6. Enable Stripe Connect (for multi-studio)

1. Go to **Connect → Settings** in Stripe Dashboard
2. Enable **Standard accounts**
3. Configure the OAuth redirect URL to your app

### 7. Test with Stripe CLI

```bash
# Install Stripe CLI
brew install stripe/stripe-cli/stripe

# Login
stripe login

# Forward webhook events to local function
stripe listen --forward-to http://localhost:54321/functions/v1/stripe-webhook

# Trigger test events
stripe trigger checkout.session.completed
stripe trigger customer.subscription.updated
```

## Payment Models

### Drop-in (One-time)
- Single class purchase via Stripe Checkout
- Metadata includes `booking_id` for confirmation
- Webhook creates/confirms the booking record

### Membership (Subscription)
- Recurring monthly/annual via Stripe Checkout (subscription mode)
- Webhook creates membership record with Stripe subscription ID
- Subscription updates sync status automatically

### Class Pack (One-time with credits)
- Fixed number of classes purchased one-time
- Tracked in `memberships` table with `classes_remaining` count
- Decremented when booking a class

## Webhook Event Flow

```
checkout.session.completed
  ├── type=drop_in     → update booking to "confirmed"
  ├── type=membership  → upsert membership record
  └── type=class_pack  → insert membership with classes_remaining

customer.subscription.updated / .deleted, invoice.payment_failed
  └── read the subscription from Stripe, store its status and period

invoice.paid (renewal)
  └── record the payment, start the new cycle, then the same subscription read

account.updated
  └── read the account from Stripe, store whether it can take payments
```

Events can arrive late or out of order. The webhook stores what Stripe reports
now, with the time it was read, and the database refuses a state older than the
one it holds. A status Tandava does not know leaves the membership unchanged and
logs a warning. If `STRIPE_SECRET_KEY` is a restricted key, it also needs read
access to Subscriptions and connected accounts.

## One open checkout per buyer and item

`checkout_attempts` holds one row per buyer and item while a Checkout Session is
open. Asking again returns the same link until the session is paid, expires, or
the price changes. Server functions are the only readers and writers.

Deploy order: apply migration 00059, deploy `stripe-webhook`, deploy
`stripe-checkout` and `native-checkout` together, then the web app. The earlier
functions keep working on the new schema; the new functions need the migration.

## Testing

Use Stripe's test card numbers:
- **Success**: `4242 4242 4242 4242`
- **Decline**: `4000 0000 0000 0002`
- **3D Secure**: `4000 0025 0000 3155`
- **Insufficient funds**: `4000 0000 0000 9995`

Any future date for expiry, any 3 digits for CVC.

## Isolated Stripe smoke harness

`npm run smoke:stripe` now requires a **disposable local Supabase project and
local owner database connection**. Migration 46 deliberately denies direct
financial-table access to `service_role`; the harness must not restore those
permissions. Its fixed SQL inspection/cleanup operations live only in
`scripts/smoke/local-store.mjs`, outside migrations and the public RPC API.

`scripts/smoke/local-stack.sh` provisions that fixture. It runs the Supabase CLI
in a fresh, never-linked temp workdir (`.smoke/stack`, git-ignored), applies every
migration in `supabase/migrations` to an empty local database, adds one test
studio and class pack (`scripts/smoke/local-fixture.sql`), sets the marker below,
serves the edge functions with `STRIPE_CONNECT_MODE=direct`, and writes the
smoke's environment to `.smoke/local.env`. It needs Docker, the Supabase CLI,
`psql`, `node`, `openssl` and `curl`, and it never reads a hosted credential.

```bash
bash scripts/smoke/local-stack.sh up        # set STRIPE_TEST_KEY first for the full run
set -a; . .smoke/local.env; set +a
SMOKE_OFFLINE=1 node scripts/smoke/stripe-smoke.mjs   # no Stripe key needed
node scripts/smoke/stripe-smoke.mjs                   # full run: needs STRIPE_TEST_KEY
bash scripts/smoke/local-stack.sh down
```

The webhook signing secret is generated per run, because the smoke signs its own
events. The only Stripe value is `STRIPE_TEST_KEY`: an `sk_test_` key, or a
restricted `rk_test_` key with **Checkout Sessions: Write** and **Charges: Read**
(the refund handler looks the charge up). Live keys are refused.

**Offline mode** (`SMOKE_OFFLINE=1`) makes no Stripe call. It proves sign-in, the
catalog read, signature checking, fulfilment and idempotent redelivery against
the real functions and migrations, builds the Checkout session locally with the
same metadata `stripe-checkout` sets (a unit test keeps the two in step), and
voids its purchase directly in the database. It does not prove that Stripe
accepts our Checkout request or the refund path.

The fixture marks only its own disposable database:

```sql
COMMENT ON DATABASE postgres IS 'tandava-stripe-smoke-disposable';
```

The runner rejects hosted/ambiguous targets and libpq host/service overrides
before authentication or Stripe requests. Its database preflight requires the
marker and verifies that the scoped financial-table runtime grants remain in
place. Checkout and webhook requests still use the application interfaces;
inspection and fallback cleanup use fixed, parameterized local SQL. Failed
final cleanup fails the run.

`.github/workflows/stripe-smoke.yml` runs both modes on that local stack inside
the runner. The **offline** job runs on pull requests that touch payments and on
demand, with no secrets. The **stripe** job runs daily and on demand from main
only, in the `stripe-smoke` environment, and reads one secret,
`SMOKE_STRIPE_TEST_KEY`. The old `SMOKE_SUPABASE_*`, `SMOKE_DATABASE_URL`,
`SMOKE_STRIPE_WEBHOOK_SECRET` and `SMOKE_CLASS_PACK_TYPE_ID` inputs are no longer
read and can be deleted from that environment.

Focused offline validation:

```bash
node --test scripts/smoke/*.test.mjs
# PostgreSQL initdb/pg_ctl/createdb/psql must be on PATH:
bash scripts/smoke/local-store.integration.sh
```

The latter creates a fresh synthetic PostgreSQL cluster, tests real inspection
and cleanup SQL with financial-table permissions withheld, stops it afterward,
and prints its retained log directory. It never contacts Supabase or Stripe.
The full smoke's signed synthetic events prove application fulfillment,
redelivery and refund handling; they do not prove card entry, Stripe webhook
delivery, or production readiness.

## Customer Portal

Members can manage their billing via Stripe's hosted Customer Portal:
- View/update payment methods
- View invoice history
- Cancel or change subscription
- Download receipts

Call `openCustomerPortal(studioId, membershipId)` in `src/lib/stripe.ts` with the
selected membership's `studio_id` and `entitlement_id` from `get_my_entitlements()`.
Both portal endpoints require UUIDs and match the signed-in profile, studio and
membership before resolving the Stripe customer through its subscription.
Clients that omit either ID receive HTTP 400. Check deployed callers before rollout.

Stripe portal sessions are customer-scoped. Both endpoints require an exact count
of one local membership for the subscription and a complete Stripe subscription
list for that customer containing only the selected subscription, including
canceled history. This deliberately excludes shared customers even when both
subscriptions belong to the same person.

The subscription must identify a membership with matching profile, studio and
membership type. Older web subscriptions can omit the app and purchase scope.
An app label, if present, must be `tandava`. Checkout can leave the customer
metadata empty. Any conflicting ownership fields block the session. Native
requires `in_person` on both the membership and subscription plus the dedicated
configuration with cancellation enabled and subscription updates disabled.

An unverifiable mapping returns 409. A failed lookup or provider exception
returns a generic 503. Logs identify the failed operation only. Account offers
retry and studio help without displaying upstream error text. Before release,
verify supported clients, provider read permissions, exact counts, latency,
legacy coverage and a staffed alternative for cancellation. Verify separately
that each customer has no unrelated invoices or payment methods. Never infer
ownership from email or repair metadata based on a portal request.

## Going Live

1. Complete Stripe account activation
2. Switch to live API keys (`pk_live_...`, `sk_live_...`)
3. Update webhook endpoint to use live signing secret
4. Test a real transaction with a small amount
5. Update `.env` on your production deployment
