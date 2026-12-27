import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const studioId = 'aaaaaaaa-0000-0000-0000-000000000001';
const membershipId = 'bbbbbbbb-0000-0000-0000-000000000001';
const plan = 'dddddddd-0000-0000-0000-000000000001';
const metadata = { type: 'membership', studio_id: studioId, profile_id: 'buyer', membership_type_id: plan, purchase_scope: 'in_person' };
const selected = { id: 'sub_selected', customer: { id: 'cus_owned', metadata: {} }, metadata };
const mocks = vi.hoisted(() => ({ client: vi.fn(), portal: vi.fn(), subscription: vi.fn(), list: vi.fn(), configuration: vi.fn(),
  eq: vi.fn(), scope: 'in_person', configId: 'bpc_native', member: true }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: mocks.client }));
vi.mock('https://esm.sh/stripe@14?target=deno', () => ({ default: class {
  subscriptions = { retrieve: mocks.subscription, list: mocks.list };
  billingPortal = { sessions: { create: mocks.portal }, configurations: { retrieve: mocks.configuration } };
} }));
describe('native physical membership billing', () => {
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks(); mocks.scope = 'in_person'; mocks.configId = 'bpc_native'; mocks.member = true;
    vi.stubGlobal('Deno', { env: { get: (key: string) => key === 'NATIVE_BILLING_PORTAL_CONFIGURATION' ? mocks.configId : key === 'APP_URL' ? 'https://tandavastudio.com' : 'test' } });
    mocks.portal.mockResolvedValue({ customer: 'cus_owned', url: 'https://billing.stripe.com/session/test' });
    mocks.subscription.mockResolvedValue(selected);
    mocks.list.mockResolvedValue({ data: [selected], has_more: false });
    mocks.configuration.mockResolvedValue({ active: true, features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: true } } });
    mocks.client.mockImplementation(() => ({
      auth: { getUser: async () => ({ data: { user: { id: 'buyer' } } }) },
      from: () => {
        const q = { select: () => q, eq: (key: string, value: unknown) => { mocks.eq(key, value); return q; }, not: () => q, limit: async () => ({ data: [{ id: membershipId }], count: 1 }),
          maybeSingle: async () => ({ data: mocks.member ? { id: membershipId, membership_type_id: plan, stripe_subscription_id: 'sub_selected', studio_id: studioId, purchase_scope: mocks.scope } : null }) };
        return q;
      },
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function invoke(body: unknown = { studioId, membershipId }) {
    const path = '../../supabase/functions/stripe-portal/handler.ts'; const { handlePortal } = await import(path);
    return handlePortal(new Request('https://edge.test/native-portal', { method: 'POST', body: JSON.stringify(body) }), true);
  }
  it.each([null, { studioId: [studioId], membershipId }, { membershipId }])('rejects malformed billing input %j', async body => {
    expect((await invoke(body)).status).toBe(400);
    expect(mocks.eq).not.toHaveBeenCalled();
    expect(mocks.configuration).not.toHaveBeenCalled();
    expect(mocks.portal).not.toHaveBeenCalled();
  });
  it('uses the selected owned membership and a dedicated no-upgrade configuration', async () => {
    expect((await invoke()).status).toBe(200);
    expect(mocks.eq).toHaveBeenCalledWith('id', membershipId); expect(mocks.eq).toHaveBeenCalledWith('profile_id', 'buyer');
    expect(mocks.eq).toHaveBeenCalledWith('studio_id', studioId);
    expect(mocks.portal).toHaveBeenCalledWith({ customer: 'cus_owned', configuration: 'bpc_native', return_url: 'https://tandavastudio.com/checkout/return?app=member&billing=1' });
  });
  it.each([{ app: 'other' }, { profile_id: 'other' }, { studio_id: membershipId },
    { purchase_scope: 'digital_or_mixed' }, { purchase_scope: undefined }])('checks provider ownership and physical scope %j', async fields => {
    mocks.subscription.mockResolvedValueOnce({ ...selected, metadata: { ...metadata, ...fields } });
    expect((await invoke()).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled();
  });
  it('blocks a second subscription on the native billing customer', async () => {
    mocks.list.mockResolvedValueOnce({ data: [selected, { id: 'sub_digital' }], has_more: false });
    expect((await invoke()).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled();
  });
  it('keeps configuration failures out of responses and logs', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.configuration.mockRejectedValueOnce(new Error('PRIVATE_CONFIGURATION_DETAIL'));
    const response = await invoke();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('PRIVATE_CONFIGURATION_DETAIL');
    expect(log.mock.calls.flat().every(value => typeof value === 'string' && !value.includes('PRIVATE_CONFIGURATION_DETAIL'))).toBe(true);
    expect(mocks.portal).not.toHaveBeenCalled();
  });
  it.each(['unknown','digital_or_mixed'])('rejects %s purchases without opening the portal', async (scope) => {
    mocks.scope = scope; expect((await invoke({ studioId, membershipId, purchase_scope: 'in_person' })).status).toBe(409);
    expect(mocks.portal).not.toHaveBeenCalled(); expect(mocks.subscription).not.toHaveBeenCalled();
  });
  it('requires explicit membership selection instead of guessing the latest subscription', async () => {
    expect((await invoke({ studioId })).status).toBe(400); expect(mocks.portal).not.toHaveBeenCalled();
  });
  it('rejects a membership outside the caller ownership query', async () => {
    mocks.member = false; expect((await invoke()).status).toBe(404); expect(mocks.portal).not.toHaveBeenCalled();
  });
  it('fails closed when no dedicated configuration is provisioned', async () => {
    mocks.configId = ''; expect((await invoke()).status).toBe(503); expect(mocks.portal).not.toHaveBeenCalled();
  });
  it.each([
    { active: false, features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: true } } },
    { active: true, features: { subscription_update: { enabled: true }, subscription_cancel: { enabled: true } } },
    { active: true, features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: false } } },
    { active: true, features: {} },
  ])('refuses unsafe or incomplete portal configuration', async (config) => {
    mocks.configuration.mockResolvedValue(config); expect((await invoke()).status).toBe(503); expect(mocks.portal).not.toHaveBeenCalled();
  });
});
