\i helpers.sql
-- Billing order and ownership (00059). Server calls run as service_role, like the
-- edge functions; assertions read as the fixture owner after RESET ROLE.

CREATE OR REPLACE FUNCTION pg_temp.membership_session(session_id text, plan uuid, amount int)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('id', session_id, 'amount_total', amount, 'currency', 'usd', 'payment_intent', NULL,
    'subscription', 'sub_' || session_id,
    'metadata', jsonb_build_object('type', 'membership', 'membership_type_id', plan, 'billing_cycle', 'monthly',
      'studio_id', pg_temp.id('studio_a'), 'profile_id', pg_temp.id('student_a1')))
$$;

DO $$
DECLARE plan uuid; r jsonb; m memberships; trial_end timestamptz := date_trunc('second', NOW()) + interval '14 days';
  period_end timestamptz;
BEGIN
  INSERT INTO membership_types (studio_id, name, price_cents, trial_days)
    VALUES (pg_temp.id('studio_a'), 'Trial plan', 8000, 14) RETURNING id INTO plan;

  -- PAY-21: a free trial is recorded with the zero total Stripe reports.
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM fulfill_stripe_checkout('evt_trial', 'checkout.session.completed', pg_temp.membership_session('cs_trial', plan, 0));
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok((SELECT amount_cents FROM transactions WHERE stripe_checkout_session_id = 'cs_trial') = 0,
    'PAY-21', 'a trial start records zero, not the plan price');
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM fulfill_stripe_checkout('evt_paid', 'checkout.session.completed', pg_temp.membership_session('cs_paid', plan, 8000));
  PERFORM fulfill_stripe_checkout('evt_free_pack', 'checkout.session.completed', jsonb_build_object('id', 'cs_free_pack',
    'amount_total', 0, 'currency', 'usd', 'metadata', jsonb_build_object('type', 'class_pack',
      'class_pack_type_id', 'aaaaaaaa-4000-0000-0000-000000000001', 'studio_id', pg_temp.id('studio_a'), 'profile_id', pg_temp.id('student_a1'))));
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok((SELECT amount_cents FROM transactions WHERE stripe_checkout_session_id = 'cs_paid') = 8000,
    'PAY-21', 'a paid start records what was paid');
  PERFORM pg_temp.ok((SELECT amount_cents FROM transactions WHERE stripe_checkout_session_id = 'cs_free_pack') = 0,
    'PAY-21', 'a free pack records zero');

  -- PAY-22: the trial period is the subscription's own.
  EXECUTE 'SET LOCAL ROLE service_role';
  r := sync_stripe_subscription('sub_cs_trial', 'trialing', trial_end - interval '14 days', trial_end, NULL, NOW());
  EXECUTE 'RESET ROLE';
  SELECT * INTO m FROM memberships WHERE stripe_subscription_id = 'sub_cs_trial';
  PERFORM pg_temp.ok(r ->> 'status' = 'synced' AND m.status = 'active' AND m.current_period_end = trial_end,
    'PAY-22', 'first period ends when the trial ends');

  -- PAY-23: an older state never replaces a newer one.
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM sync_stripe_subscription('sub_cs_trial', 'canceled', NULL, NULL, NOW(), NOW() + interval '10 seconds');
  r := sync_stripe_subscription('sub_cs_trial', 'active', NULL, trial_end + interval '1 month', NULL, NOW() + interval '5 seconds');
  EXECUTE 'RESET ROLE';
  SELECT * INTO m FROM memberships WHERE stripe_subscription_id = 'sub_cs_trial';
  PERFORM pg_temp.ok(m.status = 'cancelled' AND m.cancelled_at IS NOT NULL AND m.current_period_end = trial_end
    AND r ->> 'status' = 'nothing to update', 'PAY-23', 'a late active does not undo a cancellation');

  -- PAY-24: nor does a late renewal, though its payment is recorded.
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM renew_membership_cycle('evt_late_renewal', 'sub_cs_trial', NOW(), NOW() + interval '1 month', 8000, 'usd', 'pi_late_renewal');
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok((SELECT status FROM memberships WHERE id = m.id) = 'cancelled'
    AND (SELECT count(*) FROM transactions WHERE stripe_payment_intent_id = 'pi_late_renewal') = 1,
    'PAY-24', 'a late renewal records the money and leaves the membership cancelled');

  -- PAY-25: a renewal for an earlier cycle does not move the period or usage back.
  UPDATE memberships SET current_period_start = NOW(), current_period_end = NOW() + interval '1 month', classes_used_this_cycle = 3
    WHERE stripe_subscription_id = 'sub_cs_paid' RETURNING current_period_end INTO period_end;
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM renew_membership_cycle('evt_old_cycle', 'sub_cs_paid', NOW() - interval '1 month', NOW(), 8000, 'usd', 'pi_old_cycle');
  EXECUTE 'RESET ROLE';
  SELECT * INTO m FROM memberships WHERE stripe_subscription_id = 'sub_cs_paid';
  PERFORM pg_temp.ok(m.current_period_end = period_end AND m.classes_used_this_cycle = 3, 'PAY-25', 'an earlier cycle changes nothing but the ledger');

  -- PAY-26: an unknown status is reported, not stored as active.
  UPDATE memberships SET status = 'past_due' WHERE id = m.id;
  EXECUTE 'SET LOCAL ROLE service_role';
  r := sync_stripe_subscription('sub_cs_paid', 'something_new', NULL, NULL, NULL, NOW() + interval '1 minute');
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok((SELECT status FROM memberships WHERE id = m.id) = 'past_due' AND r ->> 'note' LIKE 'unknown subscription status%',
    'PAY-26', 'an unknown status changes nothing and is flagged');

  -- PAY-27: account state follows the same order.
  UPDATE studios SET stripe_account_id = 'acct_order' WHERE id = pg_temp.id('studio_a');
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM sync_stripe_account('acct_order', FALSE, TRUE, NOW());
  PERFORM sync_stripe_account('acct_order', TRUE, TRUE, NOW() - interval '1 minute');
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(NOT (SELECT stripe_charges_enabled FROM studios WHERE id = pg_temp.id('studio_a')),
    'PAY-27', 'an older account state does not turn charges back on');
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM sync_stripe_account('acct_order', TRUE, TRUE, NOW() + interval '1 minute');
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok((SELECT stripe_charges_enabled FROM studios WHERE id = pg_temp.id('studio_a')),
    'PAY-27', 'a newer account state is stored');
END $$;

DO $$
DECLARE blocked boolean := false; fn text; who text;
BEGIN
  -- PAY-28: one open checkout per buyer and item, closed by its own fulfilment.
  EXECUTE 'SET LOCAL ROLE service_role';
  INSERT INTO checkout_attempts (profile_id, studio_id, item_key, terms, params, stripe_session_id)
    VALUES (pg_temp.id('student_a1'), pg_temp.id('studio_a'), 'class_pack:one', 't', '{}', 'cs_open'),
           (pg_temp.id('student_a1'), pg_temp.id('studio_a'), 'class_pack:two', 't', '{}', 'cs_other'),
           (pg_temp.id('student_a2'), pg_temp.id('studio_a'), 'class_pack:one', 't', '{}', 'cs_other_buyer');
  BEGIN
    INSERT INTO checkout_attempts (profile_id, studio_id, item_key, terms, params)
      VALUES (pg_temp.id('student_a1'), pg_temp.id('studio_a'), 'class_pack:one', 't', '{}');
  EXCEPTION WHEN unique_violation THEN blocked := true; END;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(blocked, 'PAY-28', 'a second open checkout for the same buyer and item is refused');
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM fulfill_stripe_checkout('evt_open', 'checkout.session.completed', jsonb_build_object('id', 'cs_open',
    'amount_total', 10000, 'currency', 'usd', 'payment_intent', 'pi_open', 'metadata', jsonb_build_object('type', 'class_pack',
      'class_pack_type_id', 'aaaaaaaa-4000-0000-0000-000000000001', 'studio_id', pg_temp.id('studio_a'), 'profile_id', pg_temp.id('student_a1'))));
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok((SELECT array_agg(stripe_session_id ORDER BY stripe_session_id) FROM checkout_attempts) = ARRAY['cs_other', 'cs_other_buyer'],
    'PAY-28', 'fulfilment closes that checkout and no other');

  -- PAY-29: server-only.
  PERFORM pg_temp.as_user(pg_temp.id('student_a1'));
  PERFORM pg_temp.expect_denied('SELECT * FROM checkout_attempts', 'PAY-29');
  PERFORM pg_temp.expect_denied('DELETE FROM checkout_attempts', 'PAY-29');
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.as_anon();
  PERFORM pg_temp.expect_denied('SELECT * FROM checkout_attempts', 'PAY-29');
  EXECUTE 'RESET ROLE';
  FOREACH who IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH fn IN ARRAY ARRAY['sync_stripe_subscription', 'sync_stripe_account', 'renew_membership_cycle', 'fulfill_stripe_checkout'] LOOP
      PERFORM pg_temp.ok(NOT has_function_privilege(who, ('public.' || fn)::regproc, 'EXECUTE'), 'PAY-29', who || ' cannot run ' || fn);
    END LOOP;
  END LOOP;
  PERFORM pg_temp.ok(NOT has_column_privilege('authenticated', 'public.studios', 'stripe_synced_at', 'SELECT'), 'PAY-29', 'studio sync time stays server-side');
END $$;

DO $$
DECLARE r record;
BEGIN
  -- STUDIO-01: someone who taught at A before owning B gets B.
  INSERT INTO studio_staff (studio_id, profile_id, role, created_at) VALUES
    (pg_temp.id('studio_a'), pg_temp.id('staff_b'), 'teacher', NOW() - interval '2 years'),
    (pg_temp.id('studio_c'), pg_temp.id('staff_b'), 'admin', NOW() - interval '1 year');
  PERFORM pg_temp.as_user(pg_temp.id('staff_b'));
  SELECT * INTO r FROM get_my_studio();
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(r.studio_id = pg_temp.id('studio_b') AND r.staff_role = 'owner', 'STUDIO-01', 'the owned studio comes first');

  -- STUDIO-02: without an active ownership, administering comes before teaching.
  UPDATE studio_staff SET is_active = FALSE WHERE studio_id = pg_temp.id('studio_b') AND profile_id = pg_temp.id('staff_b');
  PERFORM pg_temp.as_user(pg_temp.id('staff_b'));
  SELECT * INTO r FROM get_my_studio();
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(r.studio_id = pg_temp.id('studio_c'), 'STUDIO-02', 'then a studio they administer');
  UPDATE studio_staff SET is_active = FALSE WHERE studio_id = pg_temp.id('studio_c') AND profile_id = pg_temp.id('staff_b');
  PERFORM pg_temp.as_user(pg_temp.id('staff_b'));
  SELECT * INTO r FROM get_my_studio();
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.ok(r.studio_id = pg_temp.id('studio_a') AND r.staff_role = 'teacher', 'STUDIO-02', 'then one they teach at');
END $$;
