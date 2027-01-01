import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  handle: undefined as undefined | ((request: Request) => Promise<Response>),
  createClient: vi.fn(),
  retrieveAccount: vi.fn(),
  createUser: vi.fn(),
  failProfileSave: false,
  staff: [] as Row[],
  failingTable: "",
  writes: [] as { table: string; values: Row }[],
}));

vi.mock("https://deno.land/std@0.168.0/http/server.ts", () => ({
  serve: (handle: (request: Request) => Promise<Response>) => { mocks.handle = handle; },
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: mocks.createClient }));
vi.mock("https://esm.sh/stripe@14?target=deno", () => ({
  default: class { accounts = { retrieve: mocks.retrieveAccount }; },
}));

// Evaluate each handler's real lookup against staff fixtures, including all
// filters it actually supplies. Omitting an authorization predicate must fail.
function from(table: string) {
  let rows = table === "studio_staff" ? mocks.staff : table === "studios"
    ? [{ id: "studio-one", stripe_account_id: "acct_studio", stripe_onboarding_complete: true }]
    : [];
  const query = {
    select: () => query,
    upsert: (values: Row) => { mocks.writes.push({ table, values }); return query; },
    eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return query; },
    in: (key: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[key])); return query; },
    limit: (count: number) => { rows = rows.slice(0, count); return query; },
    update: (values: Row) => {
      if (table === "profiles" && !mocks.failProfileSave) rows = [{ id: "new-profile" }];
      mocks.writes.push({ table, values }); return query; },
    insert: (values: Row) => { mocks.writes.push({ table, values }); return query; },
    maybeSingle: async () => table === mocks.failingTable
      ? { data: null, error: { message: "Read failed" } } : { data: rows[0] ?? null, error: null },
    single: async () => table === mocks.failingTable
      ? { data: null, error: { message: "Write failed" } }
      : { data: table === "import_jobs" ? { id: "job" } : rows[0] ?? null, error: null },
    then: (resolve: (value: { data: Row[]; error: { message: string } | null }) => unknown) =>
      Promise.resolve(resolve({ data: rows, error: table === mocks.failingTable ? { message: "Write failed" } : null })),
  };
  return query;
}

const endpoints = [
  { name: "stripe-connect", body: { action: "status" }, denied: 403 },
  { name: "onboarding", body: { step: "branding", data: { primaryColor: "#000000" } }, denied: 409 },
  { name: "import-members", body: { records: [{ first_name: "Incomplete record" }] }, denied: 403 },
] as const;

async function invoke(name: string, body: unknown) {
  const modulePath = `../../supabase/functions/${name}/index.ts`;
  await import(modulePath);
  return mocks.handle!(new Request(`https://edge.example/${name}`, {
    method: "POST", body: JSON.stringify(body),
  }));
}

describe("staff access to privileged edge functions", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.writes = [];
    mocks.failProfileSave = false;
    mocks.createUser.mockResolvedValue({ data: { user: { id: "new-profile" } } });
    mocks.failingTable = "";
    mocks.staff = [{ studio_id: "studio-one", profile_id: "caller", role: "owner", is_active: true }];
    vi.stubGlobal("Deno", { env: { get: () => "test-config" } });
    mocks.createClient.mockReset()
      .mockReturnValueOnce({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "caller" } } }) } })
      .mockReturnValueOnce({ from, auth: { admin: { createUser: mocks.createUser } } });
    mocks.retrieveAccount.mockResolvedValue({ id: "acct_studio", details_submitted: true, charges_enabled: true });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  for (const endpoint of endpoints) {
    it(`${endpoint.name} denies inactive staff before any mutation or Stripe call`, async () => {
      mocks.staff[0].is_active = false;
      const response = await invoke(endpoint.name, endpoint.body);
      expect(response.status).toBe(endpoint.denied);
      expect(mocks.writes).toEqual([]);
      expect(mocks.retrieveAccount).not.toHaveBeenCalled();
    });

    it(`${endpoint.name} permits its existing active-owner flow`, async () => {
      const response = await invoke(endpoint.name, endpoint.body);
      expect(response.status).toBe(200);
      expect(mocks.writes.length).toBeGreaterThan(0);
    });

    it(`${endpoint.name} denies a teacher before any mutation`, async () => {
      mocks.staff[0].role = "teacher";
      const response = await invoke(endpoint.name, endpoint.body);
      expect(response.status).toBe(endpoint.denied);
      expect(mocks.writes).toEqual([]);
      expect(mocks.retrieveAccount).not.toHaveBeenCalled();
    });
  }

  it("does not choose an arbitrary studio for an owner with two studios", async () => {
    mocks.staff.push({ ...mocks.staff[0], studio_id: "studio-two" });
    const response = await invoke("onboarding", { step: "branding", data: {} });
    expect(response.status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });

  it("uses the requested active studio when the caller owns two", async () => {
    mocks.staff.push({ ...mocks.staff[0], studio_id: "studio-two" });
    const response = await invoke("onboarding", { step: "branding", studioId: "studio-two", skip: true });
    expect(await response.json()).toMatchObject({ ok: true, studioId: "studio-two", skipped: true });
    expect(mocks.writes).toEqual([{ table: "studio_onboarding", values: expect.objectContaining({ studio_id: "studio-two" }) }]);
  });

  it.each([undefined, "studio-other"])("blocks ambiguous or foreign payout status (%s)", async studioId => {
    mocks.staff.push({ ...mocks.staff[0], studio_id: "studio-two" });
    const response = await invoke("stripe-connect", { action: "status", studioId });
    expect(response.status).toBe(studioId ? 403 : 409);
    expect(mocks.retrieveAccount).not.toHaveBeenCalled();
    expect(mocks.writes).toEqual([]);
  });

  it("does not mirror a mismatched provider account", async () => {
    mocks.retrieveAccount.mockResolvedValueOnce({ id: "acct_other", charges_enabled: true });
    const response = await invoke("stripe-connect", { action: "status", studioId: "studio-one" });
    expect(response.status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });

  it("does not let malformed input start payout onboarding", async () => {
    const response = await invoke("stripe-connect", {});
    expect(response.status).toBe(400);
    expect(mocks.writes).toEqual([]);
  });

  const batch = { records: [{ email: "member@example.test", first_name: "A", last_name: "B" }] };
  it.each(["import_jobs", "profiles"])("does not create an account after a failed %s check", async table => {
    mocks.failingTable = table;
    const response = await invoke("import-members", batch);
    expect(mocks.createUser).not.toHaveBeenCalled();
    if (table === "import_jobs") expect(response.status).toBe(503);
    else expect(await response.json()).toMatchObject({ success: 0, errors: [{ row: 1 }] });
  });

  it.each([true, false])("requires a confirmed profile before linking, missing=%s", async missing => {
    mocks.failProfileSave = missing;
    const response = await invoke("import-members", batch);
    expect(mocks.createUser).toHaveBeenCalledTimes(1);
    expect(mocks.writes.some(write => write.table === "studio_members")).toBe(!missing);
    expect(await response.json()).toMatchObject({ success: missing ? 0 : 1 });
  });

  it("refuses to write if the active owner studio changed after setup loaded", async () => {
    const response = await invoke("onboarding", { step: "studio", studioId: "studio-two", data: { studioName: "New" } });
    expect(response.status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });

  it("never treats an owner lookup failure as a new studio", async () => {
    mocks.failingTable = "studio_staff";
    const response = await invoke("onboarding", { step: "studio", data: { studioName: "New" } });
    expect(response.status).toBe(503);
    expect(mocks.writes).toEqual([]);
  });

  it.each(["studio", "branding"])("does not advance setup when %s fails to save", async step => {
    mocks.failingTable = "studios";
    const response = await invoke("onboarding", { step, studioId: "studio-one", data: { studioName: "New" } });
    expect(response.status).toBe(500);
    expect(mocks.writes.some(write => write.table === "studio_onboarding")).toBe(false);
  });

  it("does not overwrite progress after a failed lookup", async () => {
    mocks.failingTable = "studio_onboarding";
    const response = await invoke("onboarding", { step: "branding", data: { primaryColor: "#000000" } });
    expect(response.status).toBe(500);
    expect(mocks.writes.some(write => write.table === "studio_onboarding")).toBe(false);
  });

  // Team management (list, add, turn off, resend) is owner-only and writes nothing otherwise.
  for (const step of ["staff_list", "staff_history", "staff_add", "staff_set_active", "staff_set_role", "staff_resend"]) {
    const body = { step, data: { staffId: "row-1", active: false, role: "admin", staff: [{ name: "A B", email: "a@b.example", role: "admin" }] } };
    it(`onboarding ${step} denies a teacher`, async () => {
      mocks.staff[0].role = "teacher";
      const response = await invoke("onboarding", body);
      expect(response.status).toBe(403);
      expect(mocks.writes).toEqual([]);
    });
    it(`onboarding ${step} denies an inactive owner`, async () => {
      mocks.staff[0].is_active = false;
      const response = await invoke("onboarding", body);
      expect(response.status).toBe(403);
      expect(mocks.writes).toEqual([]);
    });
  }

  it("onboarding staff_set_active cannot turn off the owner", async () => {
    mocks.staff[0].id = "row-1";
    const response = await invoke("onboarding", { step: "staff_set_active", data: { staffId: "row-1", active: false } });
    expect(response.status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });

  it("onboarding staff_set_role cannot change the owner", async () => {
    mocks.staff[0].id = "row-1";
    const response = await invoke("onboarding", { step: "staff_set_role", data: { staffId: "row-1", role: "teacher" } });
    expect(response.status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });

  it("onboarding staff_set_active cannot reach another studio's staff", async () => {
    mocks.staff.push({ id: "row-9", studio_id: "studio-other", profile_id: "someone", role: "teacher", is_active: true });
    const response = await invoke("onboarding", { step: "staff_set_active", data: { staffId: "row-9", active: false } });
    expect(response.status).toBe(404);
    expect(mocks.writes).toEqual([]);
  });

  it("requires a choice when more than one studio could receive an import", async () => {
    mocks.staff.push({ ...mocks.staff[0], studio_id: "studio-two" });
    const response = await invoke("import-members", endpoints[2].body);
    expect(response.status).toBe(409);
    expect(mocks.writes).toEqual([]);
  });

  it("writes the import job only for the selected eligible studio", async () => {
    mocks.staff.push({ ...mocks.staff[0], studio_id: "studio-two" });
    const response = await invoke("import-members", { ...endpoints[2].body, studioId: "studio-two" });
    expect(response.status).toBe(200);
    expect(mocks.writes.filter(write => write.table === "import_jobs" && write.values.studio_id))
      .toEqual([{ table: "import_jobs", values: expect.objectContaining({ studio_id: "studio-two" }) }]);
  });

  it.each([null, { ...endpoints[2].body, studioId: "" }, { records: [null] }, { records: [{ email: [] }] }])(
    "refuses malformed member imports before creating a job %j", async body => {
      const response = await invoke("import-members", body);
      expect(response.status).toBe(400);
      expect(mocks.writes).toEqual([]);
    },
  );

  it("member import cannot target another studio", async () => {
    const response = await invoke("import-members", { ...endpoints[2].body, studioId: "studio-other" });
    expect(response.status).toBe(403);
    expect(mocks.writes).toEqual([]);
  });
});
