-- Applies migration 00054 (studio Stripe fields guard) to tandava-prod in one transaction.
-- The 00054 section below is byte-identical to
-- supabase/migrations/00054_studio_stripe_guard.sql. Do not edit by hand.
--
-- Prod state on Dec 2 2026 (read from the schema; prod has no migration tracking table):
-- 00001-00044 and 00046-00053 applied (00046 on Dec 1, after 00053). 00054 adds one
-- trigger function and one trigger on public.studios. It grants and revokes nothing on
-- tables, so applying it after a different migration order cannot wipe anyone's grants.
--
-- Defense in depth for the Dec 1 2026 audit HIGH TANDAVA-ADMIN-STRIPE-01.
-- Run preflight-00054.sql first and check stop_reason; run verify-00054.sql after.
-- Run once, as role postgres. Any error rolls everything back.
BEGIN;

DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'run as postgres, not %', current_user;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres' AND (rolbypassrls OR rolsuper)) THEN
    RAISE EXCEPTION 'postgres has neither BYPASSRLS nor superuser; the guard would block it. Stop';
  END IF;
  IF has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'UPDATE') THEN
    RAISE EXCEPTION '00046 is not applied (authenticated can UPDATE stripe_account_id). Stop and re-run the preflight';
  END IF;
  IF to_regprocedure('public.studios_stripe_fields_guard()') IS NOT NULL THEN
    RAISE EXCEPTION 'studios_stripe_fields_guard already exists; 00054 may already be applied. Stop and re-run the preflight';
  END IF;
END $$;

-- ===== 00054_studio_stripe_guard.sql =====
-- Studio Stripe columns are server-only, enforced by a trigger as well as by grants.
--
-- 00046 removed authenticated's UPDATE privilege on studios.stripe_account_id,
-- stripe_charges_enabled and stripe_onboarding_complete (audit HIGH
-- TANDAVA-ADMIN-STRIPE-01: a studio admin could redirect payouts with one PATCH).
-- That fix is a column grant only. The RLS policy "Owners and admins can update
-- studios" still lets owners and admins update the row, so a later broad grant
-- (the kind 00045 made) would reopen the hole. This trigger is the second lock.
--
-- Who may change these columns:
--   * service_role: the stripe-connect and onboarding edge functions.
--   * a role with BYPASSRLS or superuser (postgres, supabase_admin): migrations,
--     the dashboard SQL editor, and SECURITY DEFINER functions they own, such as
--     set_studio_charges_enabled (the Stripe webhook path, service_role-only).
-- Everyone else (anon, authenticated, including studio owners and admins) is
-- refused. Owners connect Stripe through the stripe-connect function, never by
-- writing the account id themselves.
--
-- Only changes are refused: an UPDATE that leaves these columns as they are (the
-- owner settings save) passes. An INSERT by an end-user role must leave them at
-- their defaults.
--
-- Idempotent. No data is changed.

CREATE OR REPLACE FUNCTION studios_stripe_fields_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- current_user is the role running the statement; inside a SECURITY DEFINER
  -- function it is the function's owner.
  IF current_user = 'service_role'
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles
                 WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.stripe_account_id IS NOT NULL
       OR COALESCE(NEW.stripe_charges_enabled, FALSE)
       OR COALESCE(NEW.stripe_onboarding_complete, FALSE) THEN
      RAISE EXCEPTION 'studios Stripe fields are managed by the server'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NEW.stripe_account_id IS DISTINCT FROM OLD.stripe_account_id
     OR NEW.stripe_charges_enabled IS DISTINCT FROM OLD.stripe_charges_enabled
     OR NEW.stripe_onboarding_complete IS DISTINCT FROM OLD.stripe_onboarding_complete THEN
    RAISE EXCEPTION 'studios Stripe fields are managed by the server'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- A trigger function is never called over the API.
REVOKE ALL ON FUNCTION studios_stripe_fields_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS studios_stripe_fields_guard ON public.studios;
CREATE TRIGGER studios_stripe_fields_guard
  BEFORE INSERT OR UPDATE ON public.studios
  FOR EACH ROW EXECUTE FUNCTION studios_stripe_fields_guard();

COMMIT;
