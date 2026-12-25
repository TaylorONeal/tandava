-- Applies migration 00057 (refund payment read) to tandava-prod.
-- Order: preflight-00057.sql (stop_reason null), this file once as postgres, verify-00057.sql.
-- The grant is the one in supabase/migrations/00057_refund_payment_read.sql. No data changes,
-- no function deploy needed: cancel-class already makes this read.
-- Undo: REVOKE SELECT (id, stripe_payment_intent_id) ON public.transactions FROM service_role;
BEGIN;

DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'run as postgres, not %', current_user;
  END IF;
  IF has_table_privilege('service_role', 'public.transactions', 'SELECT') THEN
    RAISE EXCEPTION '00046 is not applied (service_role can read all of transactions). Stop and re-run the preflight';
  END IF;
END $$;

GRANT SELECT (id, stripe_payment_intent_id) ON public.transactions TO service_role;

COMMIT;
