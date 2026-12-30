import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  handle: undefined as undefined | ((request: Request) => Promise<Response>),
  event: {} as Record<string, unknown>,
  rpc: vi.fn(), from: vi.fn(), subscription: vi.fn(), account: vi.fn(),
}));
vi.mock("https://deno.land/std@0.168.0/http/server.ts", () => ({
  serve: (handle: (request: Request) => Promise<Response>) => { mocks.handle = handle; },
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock("https://esm.sh/stripe@14?target=deno", () => ({
  default: class {
    static createSubtleCryptoProvider() { return {}; }
    webhooks = { constructEventAsync: async () => mocks.event };
    subscriptions = { retrieve: mocks.subscription };
    accounts = { retrieve: mocks.account };
  },
}));

const unix = (iso: string) => Date.parse(iso) / 1000;
const NOW = "2027-01-05T12:00:00.000Z";
const SENT = "2027-01-01T00:00:00.000Z";
const TRIAL_END = "2027-01-15T00:00:00.000Z";
const live = (status: string) => ({
  id: "sub_1", object: "subscription", status, canceled_at: null,
  current_period_start: unix(SENT), current_period_end: unix(TRIAL_END),
});
const missing = Object.assign(new Error("No such object"), { code: "resource_missing" });

async function deliver(type: string, object: Record<string, unknown>) {
  mocks.event = { id: "evt_1", type, created: unix(SENT), data: { object } };
  const path = "../../supabase/functions/stripe-webhook/index.ts";
  await import(path);
  return mocks.handle!(new Request("https://edge.test/stripe-webhook", { method: "POST", headers: { "stripe-signature": "test" }, body: "{}" }));
}
const synced = (name: string) => mocks.rpc.mock.calls.filter(call => call[0] === name).map(call => call[1]);

describe("webhook updates store what Stripe reports now", () => {
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    vi.stubGlobal("Deno", { env: { get: () => "test" } });
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
    mocks.rpc.mockResolvedValue({ data: { status: "synced" }, error: null });
    const query = { update: () => query, eq: () => Promise.resolve({ error: null }) };
    mocks.from.mockReturnValue(query);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each(["customer.subscription.updated", "customer.subscription.deleted"])("reads the subscription for %s", async type => {
    mocks.subscription.mockResolvedValue(live("canceled"));
    expect((await deliver(type, live("active"))).status).toBe(200);
    expect(synced("sync_stripe_subscription")).toEqual([expect.objectContaining({ p_subscription_id: "sub_1", p_status: "canceled", p_observed_at: NOW })]);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("reads the subscription after a failed payment", async () => {
    mocks.subscription.mockResolvedValue(live("active"));
    await deliver("invoice.payment_failed", { id: "in_1", object: "invoice", subscription: "sub_1" });
    expect(synced("sync_stripe_subscription")).toEqual([expect.objectContaining({ p_status: "active" })]);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("reads the subscription after a renewal is recorded", async () => {
    mocks.subscription.mockResolvedValue(live("canceled"));
    await deliver("invoice.paid", { id: "in_1", object: "invoice", subscription: "sub_1", billing_reason: "subscription_cycle",
      amount_paid: 8000, currency: "usd", period_start: unix(SENT), period_end: unix(TRIAL_END), lines: { data: [] } });
    expect(synced("renew_membership_cycle")).toHaveLength(1);
    expect(synced("sync_stripe_subscription")).toEqual([expect.objectContaining({ p_status: "canceled" })]);
  });

  it("stores the trial's own dates when a membership starts, and again on a repeat", async () => {
    mocks.subscription.mockResolvedValue(live("trialing"));
    const session = { id: "cs_1", object: "checkout.session", payment_status: "no_payment_required", amount_total: 0, subscription: "sub_1", metadata: { type: "membership" } };
    await deliver("checkout.session.completed", session);
    mocks.rpc.mockResolvedValue({ data: { status: "duplicate" }, error: null });
    await deliver("checkout.session.completed", session);
    expect(synced("sync_stripe_subscription")).toEqual(Array(2).fill(expect.objectContaining({ p_status: "trialing", p_period_end: TRIAL_END })));
  });

  it("dates an event's own copy by the event when Stripe does not know the subscription", async () => {
    mocks.subscription.mockRejectedValue(missing);
    await deliver("customer.subscription.updated", live("past_due"));
    expect(synced("sync_stripe_subscription")).toEqual([expect.objectContaining({ p_status: "past_due", p_observed_at: SENT })]);
  });

  it("asks Stripe to retry when the current state cannot be read", async () => {
    mocks.subscription.mockRejectedValue(new Error("unavailable"));
    expect((await deliver("customer.subscription.updated", live("active"))).status).toBe(500);
    expect(synced("sync_stripe_subscription")).toHaveLength(0);
  });

  it("stores the account status Stripe reports now", async () => {
    mocks.account.mockResolvedValue({ id: "acct_1", charges_enabled: false, details_submitted: true });
    await deliver("account.updated", { id: "acct_1", object: "account", charges_enabled: true, details_submitted: true });
    expect(synced("sync_stripe_account")).toEqual([{ p_account_id: "acct_1", p_charges_enabled: false, p_details_submitted: true, p_observed_at: NOW }]);
  });
});
