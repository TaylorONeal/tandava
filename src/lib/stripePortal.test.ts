import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";

const mocks = vi.hoisted(() => ({
  handle: undefined as undefined | ((request: Request) => Promise<Response>),
  portal: vi.fn(),
  retrieve: vi.fn(),
  customer: vi.fn(),
  list: vi.fn(),
  auth: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("https://deno.land/std@0.168.0/http/server.ts", () => ({
  serve: (handle: (request: Request) => Promise<Response>) => { mocks.handle = handle; },
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: mocks.createClient }));
vi.mock("https://esm.sh/stripe@14?target=deno", () => ({
  default: class {
    subscriptions = { retrieve: mocks.retrieve, list: mocks.list };
    customers = { retrieve: mocks.customer };
    billingPortal = { sessions: { create: mocks.portal } };
  },
}));

const studioId = "aaaaaaaa-0000-0000-0000-000000000001";
const older = "bbbbbbbb-0000-0000-0000-000000000001";
const newer = "bbbbbbbb-0000-0000-0000-000000000002";
const foreign = "bbbbbbbb-0000-0000-0000-000000000003";
const unlinked = "bbbbbbbb-0000-0000-0000-000000000004";
const choice = { studioId, membershipId: older };
const plan = "dddddddd-0000-0000-0000-000000000001";
const metadata = { type: "membership", studio_id: studioId, profile_id: "member", membership_type_id: plan };
const selected = { id: "sub_old", customer: "cus_old", metadata };
const detail = "PRIVATE_SYNTHETIC_PROVIDER_DETAIL";
const rows = [
  { id: newer, studio_id: studioId, profile_id: "member", stripe_subscription_id: "sub_new" },
  { id: older, studio_id: studioId, profile_id: "member", stripe_subscription_id: "sub_old" },
  { id: foreign, studio_id: studioId, profile_id: "someone_else", stripe_subscription_id: "sub_other" },
  { id: unlinked, studio_id: studioId, profile_id: "member", stripe_subscription_id: null },
];

function invoke(body: unknown) {
  return mocks.handle!(new Request("https://edge.example/stripe-portal", {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
  }));
}

describe("Stripe customer portal", () => {
  const read = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    expect(url.pathname).toBe("/rest/v1/memberships");
    const q = url.searchParams;
    const matches = rows.filter(row => Object.entries(row).every(([key, value]) => {
      const filter = q.get(key);
      return !filter || (filter === "not.is.null" ? value !== null : filter === `eq.${value}`);
    }));
    const page = matches.slice(0, Number(q.get("limit") ?? matches.length))
      .map(row => ({ ...row, membership_type_id: plan, purchase_scope: "unknown" }));
    return Response.json(page, { headers: { "content-range": `0-${page.length - 1}/${matches.length}` } });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    vi.stubGlobal("Deno", { env: { get: (name: string) => name === "APP_URL" ? "https://tandavastudio.com" : "test-config" } });
    const db = createClient("https://synthetic.invalid", "fixture", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: read },
    });
    mocks.auth.mockResolvedValue({ data: { user: { id: "member" } } });
    mocks.createClient.mockImplementation((_url, _key, options) =>
      options ? { auth: { getUser: mocks.auth } } : db);
    mocks.retrieve.mockImplementation(async (id: string) => ({
      id, metadata, customer: id === "sub_old" ? "cus_old" : { id: "cus_new", metadata: { app: "tandava" } },
    }));
    mocks.customer.mockImplementation(async id => ({ id, metadata: {} }));
    mocks.list.mockImplementation(async ({ customer }) => ({
      data: [{ id: customer === "cus_old" ? "sub_old" : "sub_new", customer, metadata }], has_more: false,
    }));
    mocks.portal.mockImplementation(async ({ customer }) => ({ customer, url: "https://billing.stripe.com/session/test" }));
    const modulePath = "../../supabase/functions/stripe-portal/index.ts";
    await import(modulePath);
  });

  it.each([[older, "sub_old", "cus_old"], [newer, "sub_new", "cus_new"]])(
    "opens the chosen same-studio membership %s", async (membershipId, subscription, customer) => {
      expect((await invoke({ studioId, membershipId, customer: "cus_ignored" })).status).toBe(200);
      expect(mocks.retrieve).toHaveBeenCalledExactlyOnceWith(subscription, { expand: ["customer"] });
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith({ customer, status: "all", limit: 2 });
      expect(mocks.portal).toHaveBeenCalledExactlyOnceWith({ customer, return_url: "https://tandavastudio.com/account" });
    },
  );

  it.each([
    { app: "other" }, { type: "pack" }, { profile_id: "different" }, { studio_id: newer },
    { membership_type_id: newer }, { membership_id: newer }, { profile_id: "" },
    { studio_id: undefined }, { membership_type_id: undefined }, { type: undefined },
  ])("refuses conflicting or incomplete subscription metadata %j", async fields => {
    mocks.retrieve.mockResolvedValueOnce({ ...selected, metadata: { ...metadata, ...fields } });
    expect((await invoke({ ...choice, metadata })).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each([
    { ...selected, id: "sub_wrong" }, { ...selected, metadata: null }, { ...selected, customer: null },
    { ...selected, customer: { id: "cus_old", deleted: true } },
    { ...selected, customer: { id: "cus_old", metadata: { app: "other" } } },
    { ...selected, customer: { id: "cus_old", metadata: { profile_id: "other" } } },
    { ...selected, customer: { id: "cus_old", metadata: { studio_id: newer } } },
    { ...selected, customer: { id: "cus_old", metadata: { subscription_id: "sub_other" } } },
  ])("refuses unverifiable provider binding %#", async subscription => {
    mocks.retrieve.mockResolvedValueOnce(subscription);
    expect((await invoke(choice)).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each([{ id: "cus_other", metadata: {} }, { id: "cus_old", deleted: true },
    { id: "cus_old", metadata: { app: "another" } }])("checks unexpanded customers %#", async customer => {
    mocks.customer.mockResolvedValueOnce(customer);
    expect((await invoke(choice)).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each([
    { data: [selected, { id: "sub_new", status: "canceled" }], has_more: false },
    { data: [selected], has_more: true }, { data: [], has_more: false },
    { data: [{ ...selected, id: "sub_other" }], has_more: false },
    { data: [{ ...selected, customer: "cus_other" }], has_more: false },
    { data: [{ ...selected, customer: { id: "cus_old", metadata: { app: "foreign" } } }], has_more: false },
    { data: [{ ...selected, metadata: { ...metadata, studio_id: newer } }], has_more: false },
  ])("blocks shared, incomplete or inconsistent customer history %#", async page => {
    mocks.list.mockResolvedValueOnce(page);
    expect((await invoke(choice)).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it("rejects a second local link to the same subscription before calling Stripe", async () => {
    const original = rows[2].stripe_subscription_id;
    try {
      rows[2].stripe_subscription_id = "sub_old";
      expect((await invoke(choice)).status).toBe(409);
      expect(mocks.retrieve).not.toHaveBeenCalled();
      expect(mocks.portal).not.toHaveBeenCalled();
    } finally {
      rows[2].stripe_subscription_id = original;
    }
  });

  it.each(["auth", "retrieve", "customer", "list", "portal"] as const)(
    "redacts %s exceptions and recovers on a new request", async operation => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      mocks[operation].mockRejectedValueOnce(new Error(detail));
      const response = await invoke(choice);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Billing is temporarily unavailable. Please try again." });
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls.flat().every(arg => typeof arg === "string" && !arg.includes(detail))).toBe(true);
      if (operation !== "portal") expect(mocks.portal).not.toHaveBeenCalled();
      expect((await invoke(choice)).status).toBe(200);
    },
  );

  const urlWithCredentials = new URL("https://billing.stripe.com/test");
  urlWithCredentials.username = "user";
  it.each([{ customer: "cus_foreign", url: "https://billing.stripe.com/test" },
    { customer: "cus_old", url: urlWithCredentials.href },
    { customer: "cus_old", url: "https://other.invalid/" }])("never returns an invalid session %#", async session => {
    mocks.portal.mockResolvedValueOnce(session);
    const response = await invoke(choice);
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("url");
  });

  it("checks a legacy subscription without app or scope labels against its original ownership fields", async () => {
    mocks.retrieve.mockResolvedValueOnce({ ...selected, metadata: { ...metadata, studio_id: studioId.toUpperCase() } });
    expect((await invoke(choice)).status).toBe(200);
    expect(mocks.customer).toHaveBeenCalledWith("cus_old");
  });

  it("does not open a portal after an ambiguous database read fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    read.mockResolvedValueOnce(Response.json([{ ...rows[1], membership_type_id: plan }]))
      .mockResolvedValueOnce(Response.json({ message: detail }, { status: 403 }));
    const response = await invoke(choice);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(detail);
    expect(JSON.stringify(log.mock.calls)).not.toContain(detail);
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each([{}, { "content-range": "0-0/2" }])("does not trust a truncated local link result %#", async headers => {
    read.mockResolvedValueOnce(Response.json([{ ...rows[1], membership_type_id: plan }]))
      .mockResolvedValueOnce(Response.json([{ id: older }], { headers }));
    expect((await invoke(choice)).status).toBe(409);
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each([
    "invalid JSON", null, [], {}, { studioId }, { membershipId: older },
    { studioId, membershipId: " " }, { studioId, membershipId: [older] },
    { studioId: [studioId], membershipId: older }, { studioId, membershipId: "invalid" },
  ])("rejects invalid selection %j before querying memberships", async body => {
    expect((await invoke(body)).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each([
    { studioId, membershipId: foreign }, { studioId, membershipId: unlinked },
    { studioId: newer, membershipId: older }, { studioId, membershipId: studioId },
  ])("does not substitute another subscription for %j", async body => {
    expect((await invoke(body)).status).toBe(404);
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it("stops on a failed membership lookup", async () => {
    read.mockResolvedValueOnce(Response.json({ message: "fixture error" }, { status: 403 }));
    expect((await invoke(choice)).status).toBe(503);
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.portal).not.toHaveBeenCalled();
  });

  it.each(["https://evil.example/", "/\t/evil.example", "javascript:alert(1)"])(
    "replaces untrusted destination %s with the account page", async (returnUrl) => {
      const response = await invoke({ ...choice, returnUrl });
      expect(response.status).toBe(200);
      expect(mocks.portal).toHaveBeenCalledWith({ customer: "cus_old", return_url: "https://tandavastudio.com/account" });
    },
  );

  it("preserves an app-relative return destination", async () => {
    await invoke({ ...choice, returnUrl: "/account?billing=done" });
    expect(mocks.portal).toHaveBeenCalledWith({ customer: "cus_old", return_url: "https://tandavastudio.com/account?billing=done" });
  });
});
