#!/usr/bin/env node
/**
 * The webhook half of the Stripe smoke test, with no Stripe account or key.
 *
 * Runs stripe-smoke.mjs against the local fixture (scripts/smoke/fixture.sh), but
 * builds the Checkout Session here from the pack's catalog row instead of asking
 * Stripe for one. The paid event and its redelivery then go through the real
 * webhook to a real database.
 *
 * Refunds are different: the webhook asks Stripe for the charge before it records
 * one. With no key that lookup must fail and nothing may be recorded, so this checks
 * for that, then makes the database call the webhook would have made.
 *
 * NOT proven here: that stripe-checkout can create a session, and that the webhook
 * records a refund end to end. Only stripe-smoke.mjs with a test key does that.
 *
 * It also reads a queued refund the way cancel-class does, through the Data API as
 * service_role, which needs the column grants in migration 00057.
 */
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { assertLocalTargets } from "./local-store.mjs";
import { run } from "./stripe-smoke.mjs";

const reply = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

/** A fetch that answers the two Checkout calls itself and passes everything else through. */
export function withoutStripe(env, fetchImpl = fetch) {
  let session;
  return async (url, init) => {
    const { hostname, pathname } = new URL(url);
    if (pathname === "/functions/v1/stripe-checkout") {
      const packTypeId = JSON.parse(init.body).classPackTypeId;
      const buyer = JSON.parse(Buffer.from(init.headers.Authorization.split(".")[1], "base64url").toString()).sub;
      const res = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/class_pack_types?id=eq.${packTypeId}&select=price_cents,class_count,validity_days,studio_id`, {
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
      });
      const [pack] = await res.json();
      session = {
        id: `cs_test_${randomUUID().replace(/-/g, "")}`, object: "checkout.session", livemode: false,
        mode: "payment", status: "open", payment_status: "unpaid", amount_total: pack.price_cents, currency: "usd",
        client_reference_id: buyer,
        metadata: {
          type: "class_pack", class_pack_type_id: packTypeId, class_count: String(pack.class_count),
          validity_days: String(pack.validity_days ?? 90), profile_id: buyer, studio_id: pack.studio_id,
        },
      };
      return reply({ url: `https://checkout.stripe.com/c/pay/${session.id}` });
    }
    if (hostname === "api.stripe.com") return reply(session);
    if (pathname === "/functions/v1/stripe-webhook" && JSON.parse(init.body).type === "charge.refunded") {
      const refused = await fetchImpl(url, init);
      if (refused.status !== 500) throw new Error(`Webhook answered ${refused.status} to a refund it could not check with Stripe, expected 500`);
      const event = JSON.parse(init.body);
      const charge = event.data.object;
      const recorded = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/rpc/record_stripe_refund`, {
        method: "POST",
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          p_event_id: event.id, p_payment_intent: charge.payment_intent, p_charge_id: charge.id,
          p_amount: charge.amount, p_amount_refunded: charge.amount_refunded,
        }),
      });
      if (!recorded.ok) throw new Error(`record_stripe_refund: ${recorded.status} ${await recorded.text()}`);
      return reply({ received: true });
    }
    return fetchImpl(url, init);
  };
}

/** The exact read cancel-class makes before it refunds anyone. */
export async function assertRefundRead(env, fetchImpl = fetch) {
  const res = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/refund_requests?select=id,transaction:transactions(stripe_payment_intent_id)&limit=1`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
  });
  if (res.status !== 200) throw new Error(`cancel-class cannot read the payment behind a refund: ${res.status} ${await res.text()}`);
}

export async function runWebhookSmoke(env = process.env, { fetchImpl = fetch, log = console.log, ...options } = {}) {
  assertLocalTargets(env);
  await assertRefundRead(env, fetchImpl);
  log("refund read allowed for cancel-class");
  log("No Stripe call in this run: the checkout session below is built locally.");
  // run() insists on a test key; nothing here sends it anywhere.
  return run({ ...env, STRIPE_TEST_KEY: ["sk", "test", "unused"].join("_") }, { ...options, log, fetchImpl: withoutStripe(env, fetchImpl) });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  runWebhookSmoke().then(
    (r) => console.log(`PASS webhook smoke ${r.sessionId}`),
    (err) => { console.error(`FAIL webhook smoke: ${err.message}`); process.exit(1); },
  );
}
