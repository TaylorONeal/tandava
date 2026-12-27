-- Applies migration 00057 (refund payment read) to tandava-prod.
-- Order: preflight-00057.sql (stop_reason null), this file once as postgres, verify-00057.sql.
-- The grant is the one in supabase/migrations/00057_refund_payment_read.sql. No data changes,
-- no function deploy needed: cancel-class already makes this read.
-- Undo: REVOKE SELECT (id, stripe_payment_intent_id) ON public.transactions FROM service_role;
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'run as postgres, not %', current_user;
  END IF;
  IF NOT has_table_privilege('service_role', 'public.refund_requests', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.refund_requests', 'UPDATE')
     OR has_any_column_privilege('service_role', 'public.transactions', 'SELECT, INSERT, UPDATE')
     OR has_table_privilege('service_role', 'public.transactions', 'DELETE, TRUNCATE')
     OR has_any_column_privilege('anon', 'public.transactions', 'SELECT')
     OR has_any_column_privilege('authenticated', 'public.transactions', 'SELECT') THEN
    RAISE EXCEPTION 'Unexpected privileges. Stop and repeat the preflight';
  END IF;
  -- Prevent a concurrent queue write between the final check and commit.
  LOCK TABLE public.refund_requests IN SHARE MODE NOWAIT;
  IF EXISTS (SELECT FROM public.refund_requests WHERE status IN ('pending', 'failed')) THEN
    RAISE EXCEPTION 'Reconcile outstanding requests before rollout';
  END IF;
END $$;

GRANT SELECT (id, stripe_payment_intent_id) ON public.transactions TO service_role;

COMMIT;
