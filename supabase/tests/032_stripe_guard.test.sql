\i helpers.sql
-- Studio Stripe fields guard (STRIPE-GUARD-*), 00054.
-- The column grants from 00046 already stop authenticated from writing these
-- columns. To prove the trigger holds on its own, this file re-opens the grant
-- inside a transaction (the "future broad re-grant" case) and rolls it back.

BEGIN;

-- Simulate a future broad re-grant, and make staff_b an admin of studio A.
GRANT UPDATE ON public.studios TO authenticated;
GRANT INSERT ON public.studios TO authenticated;
INSERT INTO studio_staff (studio_id, profile_id, role)
  VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', 'admin');
UPDATE studios SET stripe_account_id = 'acct_real', stripe_charges_enabled = TRUE,
  stripe_onboarding_complete = TRUE WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001';

DO $$
DECLARE n int; blocked boolean; acct text; charges boolean; nm text;
BEGIN
  -- STRIPE-GUARD-01: an admin cannot redirect payouts even with the column granted.
  blocked := false;
  BEGIN
    PERFORM pg_temp.as_user(pg_temp.id('staff_b'));
    UPDATE studios SET stripe_account_id = 'acct_attacker' WHERE id = pg_temp.id('studio_a');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  EXECUTE 'RESET ROLE';
  SELECT stripe_account_id INTO acct FROM studios WHERE id = pg_temp.id('studio_a');
  PERFORM pg_temp.ok(blocked AND acct = 'acct_real', 'STRIPE-GUARD-01', 'admin cannot change stripe_account_id');

  -- STRIPE-GUARD-02: the owner cannot write it directly either (stripe-connect does).
  blocked := false;
  BEGIN
    PERFORM pg_temp.as_user(pg_temp.id('staff_a'));
    UPDATE studios SET stripe_account_id = NULL WHERE id = pg_temp.id('studio_a');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(blocked, 'STRIPE-GUARD-02', 'owner cannot change stripe_account_id directly');

  -- STRIPE-GUARD-03: nor flip the charges or onboarding flags.
  blocked := false;
  BEGIN
    PERFORM pg_temp.as_user(pg_temp.id('staff_a'));
    UPDATE studios SET stripe_charges_enabled = FALSE WHERE id = pg_temp.id('studio_a');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(blocked, 'STRIPE-GUARD-03a', 'owner cannot change stripe_charges_enabled');
  blocked := false;
  BEGIN
    PERFORM pg_temp.as_user(pg_temp.id('staff_a'));
    UPDATE studios SET stripe_onboarding_complete = FALSE WHERE id = pg_temp.id('studio_a');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(blocked, 'STRIPE-GUARD-03b', 'owner cannot change stripe_onboarding_complete');

  -- STRIPE-GUARD-04: the owner settings save (other columns, Stripe ones untouched) still works.
  PERFORM pg_temp.as_user(pg_temp.id('staff_a'));
  UPDATE studios SET name = 'Studio A Renamed', page_live = TRUE WHERE id = pg_temp.id('studio_a');
  GET DIAGNOSTICS n = ROW_COUNT;
  EXECUTE 'RESET ROLE';
  SELECT name INTO nm FROM studios WHERE id = pg_temp.id('studio_a');
  PERFORM pg_temp.ok(n = 1 AND nm = 'Studio A Renamed', 'STRIPE-GUARD-04', 'owner settings save still works');

  -- STRIPE-GUARD-05: a whole-row save that re-sends the same Stripe values passes.
  PERFORM pg_temp.as_user(pg_temp.id('staff_a'));
  UPDATE studios SET stripe_account_id = 'acct_real', stripe_charges_enabled = TRUE,
    name = 'Studio A' WHERE id = pg_temp.id('studio_a');
  GET DIAGNOSTICS n = ROW_COUNT;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(n = 1, 'STRIPE-GUARD-05', 'unchanged Stripe values do not trip the guard');

  -- STRIPE-GUARD-06: an end user cannot create a studio with Stripe fields set.
  blocked := false;
  BEGIN
    PERFORM pg_temp.as_user(pg_temp.id('staff_a'));
    INSERT INTO studios (name, slug, stripe_account_id) VALUES ('Sneaky', 'sneaky-guard', 'acct_attacker');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(blocked, 'STRIPE-GUARD-06', 'end-user INSERT cannot set Stripe fields');

  -- STRIPE-GUARD-07: service_role (stripe-connect) can set the account and flags.
  EXECUTE 'SET LOCAL ROLE service_role';
  UPDATE studios SET stripe_account_id = 'acct_new', stripe_onboarding_complete = FALSE
    WHERE id = pg_temp.id('studio_a');
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE studios SET stripe_charges_enabled = FALSE WHERE id = pg_temp.id('studio_a');
  EXECUTE 'RESET ROLE';
  SELECT stripe_account_id, stripe_charges_enabled INTO acct, charges FROM studios WHERE id = pg_temp.id('studio_a');
  PERFORM pg_temp.ok(n = 1 AND acct = 'acct_new' AND NOT charges, 'STRIPE-GUARD-07', 'service_role can write Stripe fields');

  -- STRIPE-GUARD-08: the webhook RPC set_studio_charges_enabled still works as service_role.
  EXECUTE 'SET LOCAL ROLE service_role';
  n := set_studio_charges_enabled('acct_new', TRUE, TRUE);
  EXECUTE 'RESET ROLE';
  SELECT stripe_charges_enabled INTO charges FROM studios WHERE id = pg_temp.id('studio_a');
  PERFORM pg_temp.ok(n = 1 AND charges, 'STRIPE-GUARD-08', 'set_studio_charges_enabled still updates flags');

  -- STRIPE-GUARD-09: the guard function is not callable over the API.
  PERFORM pg_temp.ok(NOT has_function_privilege('anon', 'studios_stripe_fields_guard()', 'EXECUTE')
                     AND NOT has_function_privilege('authenticated', 'studios_stripe_fields_guard()', 'EXECUTE'),
                     'STRIPE-GUARD-09', 'guard function is not executable by anon or authenticated');
END $$;

ROLLBACK;

-- STRIPE-GUARD-10: the simulated re-grant did not leak out of the test.
DO $$
BEGIN
  PERFORM pg_temp.ok(NOT has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'UPDATE'),
                     'STRIPE-GUARD-10', 'authenticated still has no UPDATE on stripe_account_id');
END $$;
