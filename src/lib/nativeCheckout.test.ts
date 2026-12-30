import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), create: vi.fn(), rpc: vi.fn(), bookingFailure: false, scope: 'unknown', user: true }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: mocks.createClient }));
vi.mock('https://esm.sh/stripe@14?target=deno', () => ({ default: class { checkout = { sessions: { create: mocks.create } }; } }));

describe('native physical-service checkout', () => {
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks(); mocks.scope = 'unknown'; mocks.user = true; mocks.bookingFailure = false;
    vi.stubGlobal('Deno', { env: { get: (key: string) => ({ APP_URL: 'https://tandavastudio.com', STRIPE_CONNECT_MODE: 'direct' })[key] ?? 'test' } });
    mocks.rpc.mockResolvedValue({ error: null }); mocks.create.mockResolvedValue({ id: 'cs_test', url: 'https://checkout.stripe.com/test' });
    mocks.createClient.mockImplementation(() => ({
      auth: { getUser: async () => ({ data: { user: mocks.user ? { id: 'buyer' } : null } }) }, rpc: mocks.rpc,
      from: (table: string) => {
        const row = table === 'class_occurrences' ? { id: 'class', studio_id: 'studio', offering_id: 'offering', is_cancelled: false }
          : { studio_id: 'studio', name: 'In-person class', price_cents: 2000, drop_in_price_cents: 2000, class_count: 5, validity_days: 90, billing_cycle: 'monthly', is_active: true, purchase_scope: mocks.scope, currency: 'USD' };
        let attempt = {};
        const query = { select: () => query, eq: () => query, not: () => query, in: () => query, is: () => query,
          insert: (values: object) => { attempt = { id: 'attempt', stripe_session_id: null, ...values }; return query; },
          update: () => query, delete: () => query, maybeSingle: async () => ({ data: { id: 'attempt' }, error: null }), limit: async () => table === 'bookings' && mocks.bookingFailure
          ? { data: null, error: { message: 'database unavailable' } } : { data: [], error: null }, single: async () => ({ data: table === 'checkout_attempts' ? attempt : row, error: null }) };
        return query;
      },
    }));
  });
  afterEach(() => vi.unstubAllGlobals());
  function checkout(type: string, extra = {}, native = true) {
    return invoke({ type, occurrenceId: 'class', membershipTypeId: 'plan', classPackTypeId: 'pack', ...extra }, native);
  }
  async function invoke(body: unknown, native = true) {
    const path = '../../supabase/functions/stripe-checkout/handler.ts';
    const { handleCheckout } = await import(path);
    return handleCheckout(new Request('https://edge.test/native-checkout', { method: 'POST', headers: { Authorization: 'Bearer test' }, body: JSON.stringify(body) }), native);
  }
  it.each([null, { type: ['drop_in'], occurrenceId: 'class' }, { type: 'drop_in', occurrenceId: ['class'] },
    { type: 'membership', membershipTypeId: ['plan'] }, { type: 'class_pack', classPackTypeId: ['pack'] },
  ])('refuses malformed checkout input %j before opening a session', async body => {
    mocks.scope = 'in_person';
    expect((await invoke(body)).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each(['drop_in', 'class_pack', 'membership'])('rejects unclassified %s before holds or payment', async (type) => {
    expect((await checkout(type, { purchase_scope: 'in_person' })).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each(['drop_in', 'class_pack', 'membership'])('rejects digital/mixed %s', async (type) => {
    mocks.scope = 'digital_or_mixed'; expect((await checkout(type)).status).toBe(409); expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each(['drop_in', 'class_pack', 'membership'])('sells physical %s with frozen scope and a key per attempt', async (type) => {
    mocks.scope = 'in_person'; expect((await checkout(type)).status).toBe(200);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create.mock.calls[0][0].metadata).toMatchObject({ purchase_scope: 'in_person', purchase_channel: 'native' });
    expect(mocks.create.mock.calls[0][1].idempotencyKey).toBe('checkout:attempt');
  });
  it('rejects workshop and unknown types rather than falling through to web purchases', async () => {
    for (const type of ['workshop', 'digital', '']) expect((await checkout(type)).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('forces the hosted return page and ignores caller-supplied destinations', async () => {
    mocks.scope = 'in_person';
    await checkout('class_pack', { nativeApp: 'studio', successUrl: 'https://evil.test', cancelUrl: '/manage' });
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ success_url: 'https://tandavastudio.com/checkout/return?app=studio', cancel_url: 'https://tandavastudio.com/checkout/return?app=studio&cancelled=1' });
  });
  it.each([true, false])('stops before a hold or charge if booking lookup fails (native %s)', async native => {
    mocks.scope = 'in_person';
    mocks.bookingFailure = true;
    expect((await checkout('drop_in', {}, native)).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([true, false])('keeps provider errors out of checkout and logs (native %s)', async native => {
    mocks.scope = 'in_person';
    mocks.create.mockRejectedValueOnce(new Error('PRIVATE_PROVIDER_DETAIL'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await checkout('class_pack', {}, native);
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain('PRIVATE_PROVIDER_DETAIL');
      expect(log).not.toHaveBeenCalledWith(expect.anything(), expect.any(Error));
    } finally {
      log.mockRestore();
    }
  });
  it('never echoes a seat hold error', async () => {
    mocks.scope = 'in_person';
    mocks.rpc.mockResolvedValueOnce({ error: { message: 'Class is full PRIVATE_DETAIL' } });
    const response = await checkout('drop_in');
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain('PRIVATE_DETAIL');
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('requires an authenticated buyer', async () => {
    mocks.user = false; expect((await checkout('class_pack')).status).toBe(401); expect(mocks.create).not.toHaveBeenCalled();
  });
  it('keeps web checkout available and snapshots its actual scope', async () => {
    expect((await checkout('class_pack', {}, false)).status).toBe(200);
    expect(mocks.create.mock.calls[0][0].metadata).toMatchObject({ purchase_scope: 'unknown', purchase_channel: 'web' });
    expect(mocks.create.mock.calls[0][1].idempotencyKey).toBe('checkout:attempt');
  });
});
