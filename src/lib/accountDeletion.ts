/** Isolated Supabase adapter until this workflow is added to other backend providers. */
import { z } from 'zod';
import { supabase } from '@/lib/supabase';

export interface DeletionRequest { id: string; requested_at: string; status: 'pending' | 'processing' | 'completed' }
export function deletionExpectedBy(requestedAt: string): Date {
  const received = Date.parse(requestedAt);
  if (!Number.isFinite(received)) throw new Error('Deletion request date could not be verified.');
  return new Date(received + 30 * 24 * 60 * 60 * 1000);
}
const timestamp = z.string().datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)));
const receiptSchema = z.object({
  id: z.string().trim().min(1),
  requested_at: timestamp,
  status: z.enum(['pending', 'processing', 'completed']),
  completed_at: timestamp.nullish(),
}).refine(row => row.status === 'completed'
  ? row.completed_at != null && Date.parse(row.completed_at) >= Date.parse(row.requested_at)
  : row.completed_at == null);

export function parseDeletionRequest(value: unknown): DeletionRequest {
  const result = receiptSchema.safeParse(value);
  if (!result.success) throw new Error('Deletion request could not be verified. Refresh before retrying.');
  const { id, requested_at, status } = result.data;
  return { id, requested_at, status };
}
// New RPC is deliberately isolated from generated schema until regeneration.
const client = supabase as unknown as {
  rpc(name: string, args: Record<string, string>): Promise<{ data: unknown; error: { message: string } | null }>;
  from(name: string): { select(columns: string): { maybeSingle(): Promise<{ data: unknown; error: { message: string } | null }> } };
};
export async function getDeletionRequest(): Promise<DeletionRequest | null> {
  const { data, error } = await client.from('account_deletion_requests').select('id,requested_at,status,completed_at').maybeSingle();
  if (error) throw new Error('Deletion requests are unavailable. Please try again later.');
  return data === null ? null : parseDeletionRequest(data);
}
export async function requestAccountDeletion(confirmation: string): Promise<DeletionRequest> {
  if (confirmation !== 'DELETE') throw new Error('Type DELETE to confirm');
  const { data, error } = await client.rpc('request_account_deletion', { p_confirmation: confirmation });
  if (error) throw new Error(error.message);
  return parseDeletionRequest(data);
}
