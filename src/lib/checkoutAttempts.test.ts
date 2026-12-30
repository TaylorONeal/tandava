import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Session = { id: string; status: string; url: string | null; payment_status?: string; payment_intent?: Row; subscription?: Row; params: Row };

// The real checkout handler against a small database that enforces the attempt
// table's unique key, and a Stripe that honours idempotency keys.
const world = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  sessions: new Map<string, unknown>(),
  keys: new Map<string, string>(),
  create: vi.fn(),
  expire: vi.fn(),
  createClient: vi.fn(),
  ids: 0,
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: world.createClient }));
vi.mock("https://esm.sh/stripe@14?target=deno", () => ({
  default: class {
    checkout = { sessions: { create: world.create, expire: world.expire, retrieve: async (id: string) => structuredClone(world.sessions.get(id)) } };
  },
}));

const sessions = () => [...world.sessions.values()] as Session[];
const attempts = () => world.tables.checkout_attempts;

function from(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let action = "select";
  let values: Row = {};
  const run = (): { data: Row[] | null; error: { code: string } | null } => {
    const rows = (world.tables[table] ??= []);
    if (action === "insert") {
      if (rows.some(row => row.profile_id === values.profile_id && row.item_key === values.item_key)) return { data: null, error: { code: "23505" } };
      const row = { id: `attempt-${++world.ids}`, stripe_session_id: null, ...structuredClone(values) };
      rows.push(row);
      return { data: [{ ...row }], error: null };
    }
    const hits = rows.filter(row => filters.every(matches => matches(row)));
    if (action === "update") hits.forEach(row => Object.assign(row, values));
    if (action === "delete") world.tables[table] = rows.filter(row => !hits.includes(row));
    return { data: hits.map(row => ({ ...row })), error: null };
  };
  const one = async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; };
  const query = {
    select: () => query,
    insert: (row: Row) => { action = "insert"; values = row; return query; },
    update: (row: Row) => { action = "update"; values = row; return query; },
    delete: () => { action = "delete"; return query; },
    eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
    is: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
    in: (key: string, list: unknown[]) => { filters.push(row => list.includes(row[key])); return query; },
    not: (key: string, op: string, value: unknown) => {
      filters.push(row => op === "is" ? row[key] !== value : !String(value).slice(1, -1).split(",").includes(String(row[key])));
      return query;
    },
    limit: async () => run(),
    single: one,
    maybeSingle: one,
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return query;
}

async function checkout(type = "class_pack", extra: Row = {}) {
  const path = "../../supabase/functions/stripe-checkout/handler.ts";
  const { handleCheckout } = await import(path);
  const response: Response = await handleCheckout(new Request("https://edge.test/stripe-checkout", {
    method: "POST", headers: { Authorization: "Bearer test" },
    body: JSON.stringify({ type, occurrenceId: "class", membershipTypeId: "plan", classPackTypeId: "pack", eventId: "event", ...extra }),
  }));
  return { status: response.status, ...(await response.json() as { url?: string; error?: string }) };
}

const TYPES = ["drop_in", "class_pack", "membership", "workshop"];

describe("one open checkout per buyer and item", () => {
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T12:00:30Z") });
    vi.stubGlobal("Deno", { env: { get: (key: string) => ({ APP_URL: "https://studio.example", STRIPE_CONNECT_MODE: "direct" })[key] ?? "test" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    world.ids = 0; world.sessions.clear(); world.keys.clear();
    const plan = { studio_id: "studio", name: "Plan", price_cents: 2000, class_count: 5, validity_days: 90, billing_cycle: "monthly", trial_days: 0, is_active: true };
    world.tables = {
      checkout_attempts: [], bookings: [], memberships: [], event_registrations: [],
      studios: [{ id: "studio", currency: "USD" }],
      class_occurrences: [{ id: "class", studio_id: "studio", offering_id: "offering", is_cancelled: false }],
      offerings: [{ id: "offering", name: "Flow", drop_in_price_cents: 2000, is_active: true }],
      membership_types: [{ id: "plan", ...plan }],
      class_pack_types: [{ id: "pack", ...plan }],
      events: [{ id: "event", studio_id: "studio", title: "Workshop", price_cents: 5000, capacity: 10, registered_count: 0, status: "published" }],
    };
    world.createClient.mockImplementation(() => ({
      auth: { getUser: async () => ({ data: { user: { id: "buyer" } } }) }, rpc: async () => ({ error: null }), from,
    }));
    world.create.mockImplementation(async (params: Row, options: { idempotencyKey: string }) => {
      const known = world.keys.get(options.idempotencyKey);
      const id = known ?? `cs_${world.sessions.size + 1}`;
      if (!known) {
        world.keys.set(options.idempotencyKey, id);
        world.sessions.set(id, { id, status: "open", url: `https://checkout.example/${id}`, params } satisfies Session);
      }
      return structuredClone(world.sessions.get(id));
    });
    world.expire.mockImplementation(async (id: string) => {
      const session = world.sessions.get(id) as Session;
      if (session.status !== "open") throw Object.assign(new Error("not open"), { statusCode: 400 });
      session.status = "expired";
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each(TYPES)("gives the same %s link back minutes later", async type => {
    const first = await checkout(type);
    vi.setSystemTime(new Date("2027-01-05T12:09:00Z"));
    const second = await checkout(type);
    expect(first.status).toBe(200);
    expect(second.url).toBe(first.url);
    expect(sessions()).toHaveLength(1);
  });

  it.each(TYPES)("gives simultaneous %s requests one session", async type => {
    const answers = await Promise.all([checkout(type), checkout(type), checkout(type)]);
    expect(new Set(answers.map(answer => answer.url))).toEqual(new Set(["https://checkout.example/cs_1"]));
    expect(sessions()).toHaveLength(1);
    expect(attempts()).toHaveLength(1);
  });

  it("opens a new session once the old one has expired", async () => {
    await checkout();
    sessions()[0].status = "expired";
    expect((await checkout()).url).toBe("https://checkout.example/cs_2");
    expect(attempts()).toHaveLength(1);
  });

  it("ends the old session before opening one with a new price", async () => {
    await checkout();
    world.tables.class_pack_types[0].price_cents = 3000;
    expect((await checkout()).url).toBe("https://checkout.example/cs_2");
    expect(sessions().map(session => session.status)).toEqual(["expired", "open"]);
  });

  it("waits for a completed payment instead of selling the item again", async () => {
    await checkout();
    Object.assign(sessions()[0], { status: "complete", payment_status: "paid" });
    expect(await checkout()).toMatchObject({ status: 409, error: expect.stringContaining("being confirmed") });
    expect(sessions()).toHaveLength(1);
  });

  it("lets the buyer try again when a delayed payment failed", async () => {
    await checkout();
    Object.assign(sessions()[0], { status: "complete", payment_status: "unpaid", payment_intent: { status: "requires_payment_method" } });
    expect((await checkout()).url).toBe("https://checkout.example/cs_2");
  });

  it("replays the same request when Stripe's first answer was lost", async () => {
    const answer = world.create.getMockImplementation()!;
    world.create.mockImplementationOnce(async (...args) => { await answer(...args); throw new Error("connection lost"); });
    expect((await checkout()).status).toBe(503);
    expect((await checkout()).url).toBe("https://checkout.example/cs_1");
    expect(sessions()).toHaveLength(1);
  });

  it("does not keep an attempt Stripe refused", async () => {
    world.create.mockRejectedValueOnce(Object.assign(new Error("refused"), { statusCode: 400 }));
    expect((await checkout()).status).toBe(503);
    expect(attempts()).toHaveLength(0);
    expect((await checkout()).status).toBe(200);
  });

  it.each(["active", "past_due", "paused"])("refuses a second subscription to a plan that is %s", async status => {
    world.tables.memberships.push({ id: "m", profile_id: "buyer", membership_type_id: "plan", stripe_subscription_id: "sub", status });
    expect((await checkout("membership")).status).toBe(409);
    expect(world.create).not.toHaveBeenCalled();
  });

  it("lets a former member subscribe again", async () => {
    world.tables.memberships.push({ id: "m", profile_id: "buyer", membership_type_id: "plan", stripe_subscription_id: "sub", status: "cancelled" });
    expect((await checkout("membership")).status).toBe(200);
  });
});
