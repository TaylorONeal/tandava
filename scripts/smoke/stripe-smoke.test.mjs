import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { assertTestKey, offlineSession, paidSession, run, sessionIdFromUrl, stripeSignature } from "./stripe-smoke.mjs";

const ENV = {
  SUPABASE_URL: "http://127.0.0.1:54321",
  SMOKE_DATABASE_URL: "postgresql://postgres@127.0.0.1:54322/postgres",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
  STRIPE_TEST_KEY: "rk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  SMOKE_CLASS_PACK_TYPE_ID: "pack-type-1",
};

/** In-memory stand-in for Supabase + Stripe, mirroring fulfill_stripe_checkout / record_stripe_refund. */
function fakeBackend({ dedupe = true, voidOnRefund = true, livemode = false, reapply = false, statusOnRefund = true, failRefundOnce = false, failAfterFulfil = false, reuseSession = false, packOwner = "u1", expiresDays = 90, catalogPrice = 8000, packType = "pack-type-1", packStudio = "s1", piOnPack = true, packTotal = 5, refundAmount = true, txnCurrency = "USD" } = {}) {
  let refundFailed = false;
  let reused = false;
  const events = new Set();
  const txns = [];
  const packs = [];
  const session = {
    id: "cs_test_abc123", object: "checkout.session", livemode, amount_total: 8000, currency: "usd",
    payment_status: "unpaid", status: "open",
    metadata: { type: "class_pack", class_pack_type_id: "pack-type-1", class_count: "5", validity_days: "90", profile_id: "u1", studio_id: "s1" },
  };
  const json = (status, body) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const p = u.pathname;
    if (p === "/auth/v1/admin/users") return json(422, { msg: "already registered" });
    if (p === "/auth/v1/admin/generate_link") return json(200, { properties: { hashed_token: "h" } });
    if (p === "/auth/v1/verify") return json(200, { access_token: "jwt", user: { id: "u1" } });
    if (p === "/functions/v1/stripe-checkout") {
      if (reuseSession && !reused) {
        reused = true;
        txns.push({ id: "old", status: "refunded", class_pack_id: "old-pack", amount_cents: 8000, stripe_checkout_session_id: "cs_test_old" });
        return json(200, { url: "https://checkout.stripe.com/c/pay/cs_test_old#x" });
      }
      return json(200, { url: `https://checkout.stripe.com/c/pay/${session.id}#x` });
    }
    if (p === `/v1/checkout/sessions/${session.id}`) return json(200, session);
    if (p === "/functions/v1/stripe-webhook") {
      const sig = init.headers["Stripe-Signature"];
      const t = /t=(\d+)/.exec(sig)[1];
      const expected = createHmac("sha256", ENV.STRIPE_WEBHOOK_SECRET).update(`${t}.${init.body}`).digest("hex");
      if (!sig.includes(`v1=${expected}`)) return json(400, "Invalid signature");
      const ev = JSON.parse(init.body);
      if (dedupe && events.has(ev.id)) {
        if (reapply) packs.forEach((k) => { k.classes_remaining += 5; });
        return json(200, { received: true });
      }
      events.add(ev.id);
      const o = ev.data.object;
      if (ev.type === "checkout.session.completed") {
        const pack = { id: `pk${packs.length}`, status: "active", classes_remaining: 5, classes_total: packTotal, stripe_payment_intent_id: piOnPack ? o.payment_intent : null,
          studio_id: packStudio, profile_id: packOwner, class_pack_type_id: packType, expires_at: new Date(Date.now() + expiresDays * 86_400_000).toISOString() };
        packs.push(pack);
        txns.push({ id: `t${txns.length}`, status: "completed", class_pack_id: pack.id, amount_cents: o.amount_total, currency: txnCurrency, profile_id: packOwner, studio_id: "s1",
          stripe_checkout_session_id: o.id });
        if (failAfterFulfil) return json(500, "Handler error");
      } else if (ev.type === "charge.refunded") {
        if (failRefundOnce && !refundFailed) { refundFailed = true; return json(500, "Handler error"); }
        const pack = packs.find((k) => k.stripe_payment_intent_id === o.payment_intent);
        if (!pack) return json(500, "refund for unknown payment intent");
        const txn = txns.find((x) => x.class_pack_id === pack.id);
        txn.status = "refunded";
        if (refundAmount) txn.refunded_amount_cents = o.amount_refunded;
        if (voidOnRefund) pack.classes_remaining = 0;
        if (statusOnRefund) pack.status = "exhausted";
      }
      return json(200, { received: true });
    }
    if (p === "/rest/v1/class_pack_types") return json(200, [{ price_cents: catalogPrice, class_count: 5, validity_days: 90, studio_id: "s1" }]);
    if (p === "/rest/v1/studios") return json(200, [{ currency: "USD" }]);
    // Migration 46 denies direct service-role financial reads and writes.
    if (p === "/rest/v1/transactions" || p === "/rest/v1/class_packs") return json(403, { message: "permission denied" });
    return json(404, { path: p });
  };
  const filter = (rows, fields, keys) => structuredClone(rows.filter((row) =>
    Object.entries(fields).every(([key, value]) => row[keys[key] ?? key] === value)));
  const store = {
    preflight: async () => {},
    transactions: async (fields) => filter(txns, fields, { sessionId: "stripe_checkout_session_id", profileId: "profile_id" }),
    packs: async (fields) => filter(packs, fields, { paymentIntentId: "stripe_payment_intent_id" }),
    async sweep(profileId) {
      const ownedPacks = packs.filter((p) => p.profile_id === profileId && (p.status !== "exhausted" || p.classes_remaining > 0));
      const ownedTxns = txns.filter((t) => t.profile_id === profileId && t.status !== "refunded");
      ownedPacks.forEach((p) => Object.assign(p, { status: "exhausted", classes_remaining: 0 }));
      ownedTxns.forEach((t) => Object.assign(t, { status: "refunded", refunded_amount_cents: t.amount_cents }));
      return { packs: ownedPacks.length, transactions: ownedTxns.length };
    },
    async exhaustPacks(ids) {
      const selected = packs.filter((p) => ids.includes(p.id));
      selected.forEach((p) => Object.assign(p, { status: "exhausted", classes_remaining: 0 }));
      return selected.length;
    },
    async refundTransactions(sessionId, amountCents) {
      const selected = txns.filter((t) => t.stripe_checkout_session_id === sessionId);
      selected.forEach((t) => Object.assign(t, { status: "refunded", refunded_amount_cents: amountCents }));
      return selected.length;
    },
  };
  return { fetchImpl, store, txns, packs };
}

// No real waiting in unit tests: cleanup polling and fresh-checkout waits use this.
const quiet = { log: () => {}, sleep: async () => {} };

test("passes end to end against a correct backend and cleans up its pack", async () => {
  const b = fakeBackend();
  await run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store });
  assert.equal(b.txns.length, 1);
  assert.equal(b.txns[0].status, "refunded");
  assert.equal(b.packs[0].classes_remaining, 0);
});

test("fails when a redelivered event credits a second pack", async () => {
  const b = fakeBackend({ dedupe: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Expected 1 transaction|double-credited/);
});

test("fails when a redelivered event changes the existing pack", async () => {
  const b = fakeBackend({ reapply: true });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Redelivery changed existing rows/);
});

test("fails when a refund leaves the credits usable", async () => {
  const b = fakeBackend({ voidOnRefund: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not voided/);
});

test("fails when a refund zeroes credits but leaves the pack active", async () => {
  const b = fakeBackend({ statusOnRefund: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not voided/);
});

test("still refunds the purchase when a check after fulfilment fails", async () => {
  const b = fakeBackend({ reapply: true });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Redelivery changed/);
  assert.equal(b.txns[0].status, "refunded");
  assert.equal(b.packs[0].status, "exhausted");
});

test("retries the refund in cleanup when its first delivery fails", async () => {
  const b = fakeBackend({ failRefundOnce: true });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /charge.refunded: 500/);
  assert.equal(b.packs[0].status, "exhausted");
});

test("refunds even when the completion commits but answers 500", async () => {
  const b = fakeBackend({ failAfterFulfil: true });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /checkout.session.completed: 500/);
  assert.equal(b.packs[0].status, "exhausted");
});

test("waits for a fresh checkout when the reused session was already fulfilled", async () => {
  const b = fakeBackend({ reuseSession: true });
  const waits = [];
  await run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store, sleep: async (ms) => { waits.push(ms); }, now: () => 30_000 });
  assert.deepEqual(waits, [32_000]);
  const fresh = b.txns.find((x) => x.stripe_checkout_session_id === "cs_test_abc123");
  assert.equal(fresh.status, "refunded");
});

test("fails when the purchase is credited to someone else", async () => {
  const b = fakeBackend({ packOwner: "someone-else" });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /belongs to someone-else/);
  assert.equal(b.packs[0].status, "exhausted");
});

test("fails when the pack is created already expired", async () => {
  const b = fakeBackend({ expiresDays: -1 });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack expires in -1\.0 days, sold as 90/);
});

test("fails when the pack is credited to someone else", async () => {
  const b = fakeBackend();
  b.packs.push = function (k) { return Array.prototype.push.call(this, { ...k, profile_id: "other" }); };
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not credited to the member/);
});

test("fails when checkout charges a price other than the catalog's", async () => {
  const b = fakeBackend({ catalogPrice: 9000 });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Checkout terms differ from the catalog/);
});

test("fails when the pack is of a different catalog type", async () => {
  const b = fakeBackend({ packType: "other-type" });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not credited to the member/);
});

test("voids the pack directly when the refund answers 200 but leaves credits", async () => {
  const b = fakeBackend({ voidOnRefund: false, statusOnRefund: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not voided/);
  assert.equal(b.packs[0].classes_remaining, 0);
  assert.equal(b.packs[0].status, "exhausted");
});

test("fails when the pack is filed under another studio", async () => {
  const b = fakeBackend({ packStudio: "s2" });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not credited to the member/);
  assert.equal(b.packs[0].classes_remaining, 0);
});

test("cleans up by pack id when the pack lost its payment intent", async () => {
  const b = fakeBackend({ piOnPack: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }));
  assert.equal(b.packs[0].classes_remaining, 0);
  assert.equal(b.packs[0].status, "exhausted");
});

test("fails when the pack records the wrong total", async () => {
  const b = fakeBackend({ packTotal: 4 });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not credited to the member/);
});

test("fails when a refund leaves refunded_amount_cents unset", async () => {
  const b = fakeBackend({ refundAmount: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Refund not recorded/);
});

test("cleanup exhausts a zero-credit pack left active", async () => {
  const b = fakeBackend({ statusOnRefund: false });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Pack not voided/);
  assert.equal(b.packs[0].status, "exhausted");
});

test("cleanup marks the smoke transaction refunded when refunds keep failing", async () => {
  const b = fakeBackend({ failAfterFulfil: true });
  const realFetch = b.fetchImpl;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).endsWith("/functions/v1/stripe-webhook") && init.body.includes("charge.refunded")) {
      return new Response("Handler error", { status: 500 });
    }
    return realFetch(url, init);
  };
  await assert.rejects(run(ENV, { ...quiet, fetchImpl, store: b.store }));
  assert.equal(b.txns[0].status, "refunded");
  assert.equal(b.txns[0].refunded_amount_cents, 8000);
  assert.equal(b.packs[0].status, "exhausted");
});

test("every request carries a timeout signal and rejects redirects", async () => {
  const b = fakeBackend();
  const signals = [];
  await run(ENV, { ...quiet, store: b.store, fetchImpl: (url, init = {}) => {
    signals.push(init.signal);
    assert.equal(init.redirect, "error");
    return b.fetchImpl(url, init);
  } });
  assert.ok(signals.length > 5);
  assert.ok(signals.every((sig) => sig instanceof AbortSignal));
});

test("cleanup waits for a completion that commits after the client gave up", async () => {
  const b = fakeBackend();
  let pending = null;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).endsWith("/functions/v1/stripe-webhook") && init.body.includes("checkout.session.completed") && !pending) {
      pending = () => b.fetchImpl(url, init); // commits later
      throw new Error("The operation was aborted due to timeout");
    }
    return b.fetchImpl(url, init);
  };
  let sleeps = 0;
  const sleep = async () => { sleeps += 1; if (sleeps === 2) await pending(); };
  await assert.rejects(run(ENV, { ...quiet, fetchImpl, sleep, store: b.store }), /aborted/);
  assert.equal(b.txns[0].status, "refunded");
  assert.equal(b.packs[0].status, "exhausted");
});

test("fails when the transaction is recorded in another currency", async () => {
  const b = fakeBackend({ txnCurrency: "EUR" });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /Transaction currency EUR, session usd/);
});

test("sweeps leftovers from an earlier run before starting", async () => {
  const b = fakeBackend();
  b.packs.push({ id: "old-pack", profile_id: "u1", status: "active", classes_remaining: 5 });
  b.txns.push({ id: "old-txn", profile_id: "u1", status: "completed", amount_cents: 8000, class_pack_id: "old-pack",
    stripe_checkout_session_id: "cs_test_older" });
  await run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store });
  const oldPack = b.packs.find((k) => k.id === "old-pack");
  const oldTxn = b.txns.find((x) => x.id === "old-txn");
  assert.deepEqual([oldPack.status, oldPack.classes_remaining], ["exhausted", 0]);
  assert.deepEqual([oldTxn.status, oldTxn.refunded_amount_cents], ["refunded", 8000]);
});

test("sweeps after a successful run too", async () => {
  const b = fakeBackend();
  let completions = 0;
  const fetchImpl = async (url, init = {}) => {
    const res = await b.fetchImpl(url, init);
    if (String(url).endsWith("/functions/v1/stripe-webhook") && init.body.includes("checkout.session.completed")
        && ++completions === 1) {
      // An earlier run's webhook lands after this run's start sweep.
      b.packs.push({ id: "late-pack", profile_id: "u1", status: "active", classes_remaining: 5 });
    }
    return res;
  };
  await run(ENV, { ...quiet, fetchImpl, store: b.store });
  const late = b.packs.find((k) => k.id === "late-pack");
  assert.deepEqual([late.status, late.classes_remaining], ["exhausted", 0]);
});

test("fails when the webhook rejects the signature", async () => {
  const b = fakeBackend();
  await assert.rejects(run({ ...ENV, STRIPE_WEBHOOK_SECRET: "whsec_other" }, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }),
    /stripe-webhook checkout.session.completed: 400/);
});

test("refuses live keys and live sessions", async () => {
  assert.throws(() => assertTestKey("sk_live_x"), /test key/);
  assert.throws(() => assertTestKey("rk_live_x"), /test key/);
  assert.throws(() => paidSession({ id: "cs_live_1", livemode: true }, "pi"), /not test mode/);
  await assert.rejects(run({ ...ENV, STRIPE_TEST_KEY: "sk_live_x" }, quiet), /test key/);
  const b = fakeBackend({ livemode: true });
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /not test mode|test session/);
});

test("only accepts a Stripe test session URL from checkout", () => {
  assert.equal(sessionIdFromUrl("https://checkout.stripe.com/c/pay/cs_test_a1B2#frag"), "cs_test_a1B2");
  assert.throws(() => sessionIdFromUrl("https://checkout.stripe.com/c/pay/cs_live_a1"), /test session/);
});

test("signature has Stripe's t=...,v1=... shape", () => {
  assert.match(stripeSignature("{}", "whsec_x", 1700000000), /^t=1700000000,v1=[0-9a-f]{64}$/);
});


test("refuses hosted and ambiguous targets before any network activity", async () => {
  for (const override of [
    { SUPABASE_URL: "https://proj.supabase.co" },
    { SUPABASE_URL: "http://127.0.0.1.example.com:54321" },
    { SMOKE_DATABASE_URL: "postgresql://db.example.com/postgres" },
    { SMOKE_DATABASE_URL: "postgresql://localhost/postgres?host=remote.example" },
    { PGSERVICE: "production" },
  ]) {
    let requests = 0;
    await assert.rejects(run({ ...ENV, ...override }, {
      ...quiet, fetchImpl: async () => { requests++; throw new Error("unexpected network"); },
    }), /local|override|hosted/);
    assert.equal(requests, 0);
  }
});

test("refuses an unmarked database before auth or Stripe requests", async () => {
  let requests = 0;
  await assert.rejects(run(ENV, {
    ...quiet, store: { preflight: async () => { throw new Error("database is not disposable"); } },
    fetchImpl: async () => { requests++; throw new Error("unexpected network"); },
  }), /not disposable/);
  assert.equal(requests, 0);
});

test("a final cleanup failure cannot report a passing smoke run", async () => {
  const b = fakeBackend();
  const sweep = b.store.sweep;
  let sweeps = 0;
  b.store.sweep = async (...args) => {
    if (++sweeps === 2) throw new Error("cleanup unavailable");
    return sweep(...args);
  };
  await assert.rejects(run(ENV, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /cleanup unavailable/);
});

test("authentication failures do not expose returned credentials", async () => {
  const b = fakeBackend();
  await assert.rejects(run(ENV, { ...quiet, store: b.store, fetchImpl: (url, init) => {
    if (String(url).endsWith("/auth/v1/verify")) return new Response(JSON.stringify({ access_token: "private-token" }), { status: 200 });
    return b.fetchImpl(url, init);
  } }), (error) => error.message === "Sign in smoke member: 200");
});

test("offline mode never calls Stripe or Checkout and still proves fulfilment and redelivery", async () => {
  const b = fakeBackend();
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push(new URL(url)); return b.fetchImpl(url, init); };
  const { STRIPE_TEST_KEY: _unused, ...withoutKey } = ENV;
  const result = await run({ ...withoutKey, SMOKE_OFFLINE: "1" }, { ...quiet, fetchImpl, store: b.store });
  assert.equal(result.offline, true);
  assert.ok(!seen.some((u) => u.hostname.endsWith("stripe.com")), "no request may reach Stripe");
  assert.ok(!seen.some((u) => u.pathname === "/functions/v1/stripe-checkout"), "Checkout is not called offline");
  assert.equal(seen.filter((u) => u.pathname === "/functions/v1/stripe-webhook").length, 2, "completion delivered twice, no refund event");
  assert.equal(b.txns.length, 1);
  assert.deepEqual([b.txns[0].status, b.txns[0].refunded_amount_cents], ["refunded", 8000]);
  assert.deepEqual([b.packs[0].status, b.packs[0].classes_remaining], ["exhausted", 0]);
});

test("offline mode fails when a redelivered event credits a second pack", async () => {
  const b = fakeBackend({ dedupe: false });
  await assert.rejects(run({ ...ENV, SMOKE_OFFLINE: "1" }, { ...quiet, fetchImpl: b.fetchImpl, store: b.store }), /double-credited/);
  assert.ok(b.packs.every((p) => p.status === "exhausted" && p.classes_remaining === 0), "no usable smoke pack survives");
});

test("offline mode still refuses hosted targets", async () => {
  await assert.rejects(run({ ...ENV, SMOKE_OFFLINE: "1", SUPABASE_URL: "https://abc.supabase.co" }, quiet), /hosted targets are refused/);
});

test("the offline session carries the same terms checkout would sell", () => {
  const session = offlineSession({
    catalog: { price_cents: 8000, class_count: 5, validity_days: null, studio_id: "s1", purchase_scope: "online" },
    packTypeId: "pack-type-1", profileId: "u1", currency: "USD",
  });
  assert.match(session.id, /^cs_test_[A-Za-z0-9]+$/);
  assert.equal(session.livemode, false);
  assert.deepEqual([session.amount_total, session.currency], [8000, "usd"]);
  assert.deepEqual(session.metadata, {
    type: "class_pack", purchase_scope: "online", purchase_channel: "web", class_pack_type_id: "pack-type-1",
    class_count: "5", validity_days: "90", profile_id: "u1", studio_id: "s1", platform_fee_cents: "0",
  });
});

test("the offline session has exactly the metadata keys stripe-checkout sets for a class pack", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../../supabase/functions/stripe-checkout/handler.ts", import.meta.url), "utf8");
  const branch = src.slice(src.indexOf('type: "class_pack",'));
  const block = branch.slice(0, branch.indexOf("},"));
  const keys = [...block.matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]).sort();
  const session = offlineSession({
    catalog: { price_cents: 1, class_count: 1, validity_days: 1, studio_id: "s", purchase_scope: "online" },
    packTypeId: "p", profileId: "u", currency: "usd",
  });
  // attributionFor adds optional visit keys only when the browser sends them.
  assert.deepEqual(Object.keys(session.metadata).sort(), keys);
});
