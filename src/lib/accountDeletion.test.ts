import { describe, expect, it, vi, beforeEach } from 'vitest';
const rpc = vi.hoisted(() => vi.fn());
const maybeSingle = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, from: () => ({ select: () => ({ maybeSingle }) }) } }));
import { getDeletionRequest, deletionExpectedBy, parseDeletionRequest, requestAccountDeletion } from './accountDeletion';
describe('account deletion initiation', () => {
  beforeEach(() => { rpc.mockReset(); });
  it('requires explicit confirmation before calling server', async () => {
    await expect(requestAccountDeletion('delete')).rejects.toThrow('Type DELETE');
    expect(rpc).not.toHaveBeenCalled();
  });
  it('does not claim completion after server rejection', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Sign in again' } });
    await expect(requestAccountDeletion('DELETE')).rejects.toThrow('Sign in again');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('does not automatically retry ambiguous outcomes', async () => {
    rpc.mockImplementation(async () => { throw new Error('Network error'); });
    await expect(requestAccountDeletion('DELETE')).rejects.toThrow('Network error');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('sends no client-selected user ID or processing status', async () => {
    const result = { id: 'ref', requested_at: '2026-10-19T00:00:00Z', status: 'pending' };
    rpc.mockResolvedValue({ data: result, error: null });
    expect(await requestAccountDeletion('DELETE')).toEqual(result);
    expect(rpc).toHaveBeenCalledWith('request_account_deletion', { p_confirmation: 'DELETE' });
  });
  const receipt = { id: 'ref', requested_at: '2026-10-19T00:00:00.123456+00:00', status: 'processing' };
  it.each([
    { status: ['pending'] }, { id: ' ' }, { requested_at: '0' }, { requested_at: '2026-02-31T00:00:00Z' },
    { status: 'completed' }, { status: 'completed', completed_at: '2026-10-18T00:00:00Z' },
    { completed_at: '2026-10-20T00:00:00Z' },
  ])('rejects contradictory or malformed receipt fields %j', fields => {
    expect(() => parseDeletionRequest({ ...receipt, ...fields })).toThrow('could not be verified');
  });
  it('distinguishes an empty read from a malformed read and can recover', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: false })
      .mockResolvedValueOnce({ data: receipt });
    expect(await getDeletionRequest()).toBeNull();
    await expect(getDeletionRequest()).rejects.toThrow('could not be verified');
    expect(await getDeletionRequest()).toEqual(receipt);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('accepts a dated completion and only returns display fields', () => {
    const completed = { ...receipt, status: 'completed' };
    expect(parseDeletionRequest({ ...completed, completed_at: '2026-10-20T00:00:00Z' })).toEqual(completed);
  });
  it('rejects unverified success payloads', () => {
    for (const result of [null, {}, { id: 'ref', requested_at: 'date', status: 'deleted' }]) {
      expect(() => parseDeletionRequest(result)).toThrow('could not be verified');
    }
  });
});

it('keeps the 30-day deadline tied to receipt even across month boundaries', () => {
  expect(deletionExpectedBy('2026-11-05T10:00:00Z').toISOString()).toBe('2026-12-05T10:00:00.000Z');
  expect(() => deletionExpectedBy('invalid')).toThrow('could not be verified');
});
