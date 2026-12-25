import assert from "node:assert/strict";
import test from "node:test";
import { assertRefundRead, runWebhookSmoke, withoutStripe } from "./webhook-smoke.mjs";

const ENV = { SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY: "eyJ-local" };
const jwt = `h.${Buffer.from(JSON.stringify({ sub: "buyer-1" })).toString("base64url")}.s`;

test("builds the session from the catalog and never calls Stripe", async () => {
  const hosts = [];
  const fetchImpl = withoutStripe(ENV, async (url) => {
    hosts.push(new URL(url).hostname);
    return new Response(JSON.stringify([{ price_cents: 8000, class_count: 5, validity_days: 90, studio_id: "s1" }]));
  });
  const checkout = await fetchImpl(`${ENV.SUPABASE_URL}/functions/v1/stripe-checkout`, {
    headers: { Authorization: `Bearer ${jwt}` }, body: JSON.stringify({ classPackTypeId: "pack-1" }),
  });
  const id = /cs_test_[a-z0-9]+/.exec((await checkout.json()).url)[0];
  const session = await (await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${id}`, {})).json();
  assert.equal(session.id, id);
  assert.equal(session.livemode, false);
  assert.equal(session.amount_total, 8000);
  assert.equal(session.metadata.profile_id, "buyer-1");
  assert.deepEqual(hosts, ["127.0.0.1"]);
});

test("fails when cancel-class could not read the payment to refund", async () => {
  const denied = async () => new Response('{"code":"42501"}', { status: 403 });
  await assert.rejects(assertRefundRead(ENV, denied), /cancel-class cannot read/);
});

test("refuses a hosted target before any request", async () => {
  const fetchImpl = () => assert.fail("no request expected");
  await assert.rejects(runWebhookSmoke({ ...ENV, SUPABASE_URL: "https://x.supabase.co" }, { fetchImpl }), /disposable local/);
});

test("a refund is recorded only after the webhook refused to trust it without Stripe", async () => {
  const event = { id: "evt_1", type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_1", amount: 8000, amount_refunded: 8000 } } };
  const send = (webhookStatus, calls = []) => withoutStripe(ENV, async (url) => {
    calls.push(new URL(url).pathname);
    return new Response("{}", { status: url.includes("stripe-webhook") ? webhookStatus : 200 });
  })(`${ENV.SUPABASE_URL}/functions/v1/stripe-webhook`, { method: "POST", headers: {}, body: JSON.stringify(event) });
  const calls = [];
  assert.equal((await send(500, calls)).status, 200);
  assert.deepEqual(calls, ["/functions/v1/stripe-webhook", "/rest/v1/rpc/record_stripe_refund"]);
  await assert.rejects(send(200), /expected 500/);
});
