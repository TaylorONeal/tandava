-- 00059: Billing order and ownership.
--
-- 1. checkout_attempts: one open Checkout Session per buyer and item, kept by a
--    unique key so that simultaneous requests share one session.
-- 2. Stripe state is written in the order it was read. Memberships and studios keep
--    the time of the state they hold, and an older one is not stored. A status we do
--    not know changes nothing.
-- 3. A completed checkout records the total Stripe reports, zero included.
-- 4. get_my_studio() prefers a studio the caller owns.
--
-- Deploy this BEFORE stripe-checkout, native-checkout and stripe-webhook. The function
-- signatures the current webhook calls are unchanged, so it keeps working in between.
-- No existing data is changed.

-- ---------------------------------------------------------------------------
-- 1. Open checkouts (server-only)
-- ---------------------------------------------------------------------------
-- A row exists only while its session is open or its payment is settling. The stripe-
-- checkout function removes ended ones, and fulfilment removes paid ones.
CREATE TABLE checkout_attempts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(), -- also the Stripe idempotency key
  profile_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  studio_id         UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  item_key          TEXT NOT NULL,          -- e.g. 'membership:<membership_type_id>'
  terms             TEXT NOT NULL,          -- hash of the price, plan and return page offered
  params            JSONB NOT NULL,         -- the exact request, so a retry repeats it
  stripe_session_id TEXT UNIQUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (profile_id, item_key)
);
CREATE INDEX idx_checkout_attempts_studio ON checkout_attempts (studio_id);

ALTER TABLE checkout_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No client access to checkout attempts"
  ON checkout_attempts FOR ALL USING (FALSE) WITH CHECK (FALSE);
REVOKE ALL ON checkout_attempts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON checkout_attempts TO service_role;
GRANT UPDATE (stripe_session_id) ON checkout_attempts TO service_role;

-- Every public table carries the account-deletion write barrier (00049).
CREATE TRIGGER deletion_actor_write_guard BEFORE INSERT OR UPDATE OR DELETE ON checkout_attempts
  FOR EACH ROW EXECUTE FUNCTION guard_deleting_actor();

-- ---------------------------------------------------------------------------
-- 2. Stripe state, newest wins
-- ---------------------------------------------------------------------------
ALTER TABLE memberships ADD COLUMN stripe_synced_at TIMESTAMPTZ;
ALTER TABLE studios ADD COLUMN stripe_synced_at TIMESTAMPTZ;
COMMENT ON COLUMN memberships.stripe_synced_at IS 'When the stored subscription state was read from Stripe. Older states are not written.';
COMMENT ON COLUMN studios.stripe_synced_at IS 'When the stored Connect account state was read from Stripe. Older states are not written.';

CREATE FUNCTION sync_stripe_subscription(
  p_subscription_id TEXT,
  p_status          TEXT,          -- Stripe's subscription status
  p_period_start    TIMESTAMPTZ,
  p_period_end      TIMESTAMPTZ,
  p_cancelled_at    TIMESTAMPTZ,
  p_observed_at     TIMESTAMPTZ    -- when Stripe reported this state
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status membership_status := CASE p_status
    WHEN 'active'             THEN 'active'
    WHEN 'trialing'           THEN 'active'
    WHEN 'past_due'           THEN 'past_due'
    WHEN 'unpaid'             THEN 'past_due'
    WHEN 'incomplete'         THEN 'past_due'
    WHEN 'incomplete_expired' THEN 'expired'
    WHEN 'canceled'           THEN 'cancelled'
    WHEN 'paused'             THEN 'paused'
  END;
  n INTEGER;
BEGIN
  IF v_status IS NULL THEN
    RETURN jsonb_build_object('status', 'unchanged',
      'note', 'unknown subscription status ' || COALESCE(p_status, 'none') || ' for ' || p_subscription_id);
  END IF;

  UPDATE memberships SET
    status = v_status,
    current_period_start = COALESCE(p_period_start, current_period_start),
    current_period_end = COALESCE(p_period_end, current_period_end),
    cancelled_at = CASE WHEN v_status = 'cancelled' THEN COALESCE(p_cancelled_at, cancelled_at, NOW()) ELSE cancelled_at END,
    stripe_synced_at = p_observed_at
  WHERE stripe_subscription_id = p_subscription_id
    AND (stripe_synced_at IS NULL OR stripe_synced_at <= p_observed_at);
  GET DIAGNOSTICS n = ROW_COUNT;
  -- No row: a newer state is stored, or the purchase has not been fulfilled yet
  -- (fulfilment is followed by its own sync).
  RETURN jsonb_build_object('status', CASE WHEN n > 0 THEN 'synced' ELSE 'nothing to update' END);
END;
$$;

CREATE FUNCTION sync_stripe_account(
  p_account_id        TEXT,
  p_charges_enabled   BOOLEAN,
  p_details_submitted BOOLEAN,
  p_observed_at       TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE studios SET
    stripe_charges_enabled = COALESCE(p_charges_enabled, FALSE),
    stripe_onboarding_complete = COALESCE(p_details_submitted, FALSE),
    stripe_synced_at = p_observed_at
  WHERE stripe_account_id = p_account_id
    AND (stripe_synced_at IS NULL OR stripe_synced_at <= p_observed_at);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('status', CASE WHEN n > 0 THEN 'synced' ELSE 'nothing to update' END);
END;
$$;

REVOKE ALL ON FUNCTION sync_stripe_subscription(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION sync_stripe_account(TEXT, BOOLEAN, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sync_stripe_subscription(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION sync_stripe_account(TEXT, BOOLEAN, BOOLEAN, TIMESTAMPTZ) TO service_role;

-- A renewal always records its money, but only the current or a later cycle resets
-- usage, and it never restarts a membership that has ended.
CREATE OR REPLACE FUNCTION renew_membership_cycle(
  p_event_id        TEXT,
  p_subscription_id TEXT,
  p_period_start    TIMESTAMPTZ,
  p_period_end      TIMESTAMPTZ,
  p_amount_cents    INTEGER,
  p_currency        TEXT,
  p_payment_intent  TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted INTEGER;
  v_mem memberships%ROWTYPE;
BEGIN
  INSERT INTO stripe_events (id, type) VALUES (p_event_id, 'invoice.paid') ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN RETURN jsonb_build_object('status', 'duplicate'); END IF;

  SELECT * INTO v_mem FROM memberships WHERE stripe_subscription_id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'renewal for unknown subscription %, retry later', p_subscription_id;
  END IF;

  UPDATE memberships SET
    status = 'active',
    current_period_start = p_period_start,
    current_period_end = p_period_end,
    classes_used_this_cycle = 0
  WHERE id = v_mem.id
    AND status NOT IN ('cancelled', 'expired')
    AND p_period_start >= COALESCE(current_period_start, p_period_start);

  INSERT INTO transactions (studio_id, profile_id, type, status, amount_cents, currency,
                            stripe_payment_intent_id, membership_id)
  VALUES (v_mem.studio_id, v_mem.profile_id, 'membership_renewal', 'completed',
          COALESCE(p_amount_cents, 0), UPPER(COALESCE(p_currency, 'USD')), p_payment_intent, v_mem.id);

  UPDATE stripe_events SET processed_at = NOW() WHERE id = p_event_id;
  RETURN jsonb_build_object('status', 'processed');
END;
$$;
REVOKE ALL ON FUNCTION renew_membership_cycle(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION renew_membership_cycle(TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, TEXT, TEXT) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Fulfilment (00050) with Stripe's own total, closing the open checkout
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fulfill_stripe_checkout(
  p_event_id   TEXT,
  p_event_type TEXT,
  p_session    JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meta        JSONB := COALESCE(p_session -> 'metadata', '{}'::jsonb);
  v_kind        TEXT  := v_meta ->> 'type';
  v_studio_id   UUID  := NULLIF(v_meta ->> 'studio_id', '')::uuid;
  v_profile_id  UUID  := NULLIF(v_meta ->> 'profile_id', '')::uuid;
  v_amount      INTEGER := COALESCE((p_session ->> 'amount_total')::int, 0);
  v_currency    TEXT  := UPPER(COALESCE(NULLIF(p_session ->> 'currency', ''), 'USD'));
  v_pi          TEXT  := NULLIF(p_session ->> 'payment_intent', '');
  v_session_id  TEXT  := NULLIF(p_session ->> 'id', '');
  v_fee         INTEGER := NULLIF(v_meta ->> 'platform_fee_cents', '')::int;
  v_inserted    INTEGER;
  v_txn_id      UUID;
  v_note        TEXT;
  v_occ         class_occurrences%ROWTYPE;
  v_taken       INTEGER;
  v_mt          membership_types%ROWTYPE;
  v_period_end  TIMESTAMPTZ;
  v_mem_id      UUID;
  v_pt          class_pack_types%ROWTYPE;
  v_pack_id     UUID;
  v_balance     INTEGER;
  v_tier        UUID;
BEGIN
  INSERT INTO stripe_events (id, type) VALUES (p_event_id, p_event_type) ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('status', 'duplicate');
  END IF;

  -- This session has been paid, so it is no longer the buyer's open checkout.
  DELETE FROM checkout_attempts WHERE stripe_session_id = v_session_id;

  -- The same payment can arrive under a different event id (for example
  -- checkout.session.completed and checkout.session.async_payment_succeeded).
  IF EXISTS (SELECT 1 FROM transactions
             WHERE (v_pi IS NOT NULL AND stripe_payment_intent_id = v_pi)
                OR (v_session_id IS NOT NULL AND stripe_checkout_session_id = v_session_id)) THEN
    UPDATE stripe_events SET processed_at = NOW(), note = 'payment already fulfilled by another event' WHERE id = p_event_id;
    RETURN jsonb_build_object('status', 'duplicate', 'reason', 'payment already fulfilled');
  END IF;

  IF v_kind IS NULL THEN
    UPDATE stripe_events SET processed_at = NOW(), note = 'no metadata.type; ignored' WHERE id = p_event_id;
    RETURN jsonb_build_object('status', 'ignored');
  END IF;
  IF v_studio_id IS NULL OR v_profile_id IS NULL THEN
    RAISE EXCEPTION 'checkout session % is missing studio_id/profile_id metadata', v_session_id;
  END IF;

  IF v_kind = 'drop_in' THEN
    SELECT * INTO v_occ FROM class_occurrences
      WHERE id = NULLIF(v_meta ->> 'occurrence_id', '')::uuid FOR UPDATE;
    IF NOT FOUND OR v_occ.studio_id <> v_studio_id THEN
      RAISE EXCEPTION 'drop-in class % not found for studio %', v_meta ->> 'occurrence_id', v_studio_id;
    END IF;

    INSERT INTO transactions (studio_id, profile_id, type, status, amount_cents, currency,
                              platform_fee_cents, stripe_payment_intent_id, stripe_checkout_session_id)
    VALUES (v_studio_id, v_profile_id, 'drop_in', 'completed', v_amount, v_currency,
            v_fee, v_pi, v_session_id)
    RETURNING id INTO v_txn_id;

    SELECT count(*) INTO v_taken FROM bookings
      WHERE class_occurrence_id = v_occ.id AND status IN ('confirmed', 'checked_in');

    IF EXISTS (SELECT 1 FROM bookings WHERE class_occurrence_id = v_occ.id AND profile_id = v_profile_id
               AND status NOT IN ('cancelled', 'late_cancel')) THEN
      v_note := 'already booked: duplicate payment, refund needed';
    ELSIF v_occ.is_cancelled THEN
      v_note := 'class cancelled: refund needed';
      -- Paid after the studio cancelled: queue the refund and the notice like
      -- everyone else in the class, so the owner's follow-up covers them (00043).
      PERFORM class_cancel_queue_late_payment(v_occ.id, v_profile_id, v_txn_id);
    ELSIF v_taken >= v_occ.capacity THEN
      v_note := 'class full: refund needed';
    ELSE
      INSERT INTO bookings (studio_id, class_occurrence_id, profile_id, status, transaction_id)
      VALUES (v_studio_id, v_occ.id, v_profile_id, 'confirmed', v_txn_id);
    END IF;

  ELSIF v_kind = 'membership' THEN
    SELECT * INTO v_mt FROM membership_types WHERE id = NULLIF(v_meta ->> 'membership_type_id', '')::uuid;
    IF NOT FOUND OR v_mt.studio_id <> v_studio_id THEN
      RAISE EXCEPTION 'membership type % not found for studio %', v_meta ->> 'membership_type_id', v_studio_id;
    END IF;
    -- The cycle sold at checkout (metadata, 00042), else the plan's current one.
    -- A starting value: the webhook then stores the subscription's own period,
    -- trial included (sync_stripe_subscription).
    v_period_end := CASE COALESCE(NULLIF(v_meta ->> 'billing_cycle', ''), v_mt.billing_cycle::text)
      WHEN 'weekly'    THEN NOW() + INTERVAL '7 days'
      WHEN 'quarterly' THEN NOW() + INTERVAL '3 months'
      WHEN 'annual'    THEN NOW() + INTERVAL '1 year'
      ELSE NOW() + INTERVAL '1 month' END;

    INSERT INTO memberships (studio_id, profile_id, membership_type_id, status,
                             current_period_start, current_period_end, stripe_subscription_id, purchase_scope)
    VALUES (v_studio_id, v_profile_id, v_mt.id, 'active', NOW(), v_period_end, NULLIF(p_session ->> 'subscription', ''), COALESCE(v_meta ->> 'purchase_scope', 'unknown'))
    RETURNING id INTO v_mem_id;

    INSERT INTO transactions (studio_id, profile_id, type, status, amount_cents, currency,
                              platform_fee_cents, stripe_payment_intent_id, stripe_checkout_session_id, membership_id)
    VALUES (v_studio_id, v_profile_id, 'membership_purchase', 'completed',
            COALESCE((p_session ->> 'amount_total')::int, v_mt.price_cents, 0), v_currency, v_fee, v_pi, v_session_id, v_mem_id);

  ELSIF v_kind = 'class_pack' THEN
    SELECT * INTO v_pt FROM class_pack_types WHERE id = NULLIF(v_meta ->> 'class_pack_type_id', '')::uuid;
    IF NOT FOUND OR v_pt.studio_id <> v_studio_id THEN
      RAISE EXCEPTION 'class pack type % not found for studio %', v_meta ->> 'class_pack_type_id', v_studio_id;
    END IF;

    INSERT INTO class_packs (studio_id, profile_id, class_pack_type_id, status, classes_remaining,
                             classes_total, expires_at, stripe_payment_intent_id, purchase_scope)
    -- The terms sold at checkout (metadata, 00042), else the pack's current ones.
    VALUES (v_studio_id, v_profile_id, v_pt.id, 'active',
            COALESCE(NULLIF(v_meta ->> 'class_count', '')::int, v_pt.class_count),
            COALESCE(NULLIF(v_meta ->> 'class_count', '')::int, v_pt.class_count),
            NOW() + make_interval(days => COALESCE(NULLIF(v_meta ->> 'validity_days', '')::int, v_pt.validity_days, 90)), v_pi, COALESCE(v_meta ->> 'purchase_scope', 'unknown'))
    RETURNING id INTO v_pack_id;

    INSERT INTO transactions (studio_id, profile_id, type, status, amount_cents, currency,
                              platform_fee_cents, stripe_payment_intent_id, stripe_checkout_session_id, class_pack_id)
    VALUES (v_studio_id, v_profile_id, 'class_pack_purchase', 'completed',
            COALESCE((p_session ->> 'amount_total')::int, v_pt.price_cents, 0), v_currency, v_fee, v_pi, v_session_id, v_pack_id);

  ELSIF v_kind = 'workshop' THEN
    v_balance := COALESCE(NULLIF(v_meta ->> 'balance_due_cents', '')::int, 0);
    v_tier    := NULLIF(v_meta ->> 'tier_id', '')::uuid;

    INSERT INTO transactions (studio_id, profile_id, type, status, amount_cents, currency,
                              platform_fee_cents, stripe_payment_intent_id, stripe_checkout_session_id)
    VALUES (v_studio_id, v_profile_id, 'workshop', 'completed', v_amount, v_currency, v_fee, v_pi, v_session_id)
    RETURNING id INTO v_txn_id;

    INSERT INTO event_registrations (event_id, studio_id, profile_id, pricing_tier_id, status,
                                     amount_paid_cents, deposit_paid_cents, balance_due_cents, transaction_id)
    VALUES (NULLIF(v_meta ->> 'event_id', '')::uuid, v_studio_id, v_profile_id, v_tier, 'registered',
            v_amount, CASE WHEN v_balance > 0 THEN v_amount ELSE 0 END, v_balance, v_txn_id);

    PERFORM increment_event_registered(NULLIF(v_meta ->> 'event_id', '')::uuid);
    IF v_tier IS NOT NULL THEN PERFORM increment_tier_registered(v_tier); END IF;

  ELSE
    UPDATE stripe_events SET processed_at = NOW(), note = 'unknown type ' || v_kind WHERE id = p_event_id;
    RETURN jsonb_build_object('status', 'ignored', 'reason', 'unknown type');
  END IF;

  UPDATE stripe_events SET processed_at = NOW(), note = v_note WHERE id = p_event_id;
  RETURN jsonb_build_object('status', 'processed', 'kind', v_kind, 'note', v_note);
END;
$$;
REVOKE ALL ON FUNCTION fulfill_stripe_checkout(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fulfill_stripe_checkout(text,text,jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. The caller's studio, by ownership first (was: oldest role of any kind)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_my_studio()
RETURNS TABLE (
  studio_id UUID,
  name TEXT,
  slug TEXT,
  timezone TEXT,
  currency TEXT,
  discoverable BOOLEAN,
  brand_primary_color TEXT,
  brand_secondary_color TEXT,
  logo_url TEXT,
  express_booking_enabled BOOLEAN,
  staff_role user_role,
  page_live BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.id, s.name, s.slug, s.timezone, s.currency, s.discoverable,
    s.brand_primary_color, s.brand_secondary_color, s.logo_url,
    s.express_booking_enabled,
    ss.role,
    s.page_live
  FROM studio_staff ss
  JOIN studios s ON s.id = ss.studio_id
  WHERE ss.profile_id = auth.uid()
    AND ss.is_active = TRUE
  ORDER BY (ss.role = 'owner') DESC, (ss.role = 'admin') DESC, ss.created_at ASC
  LIMIT 1;
$$;
COMMENT ON FUNCTION get_my_studio() IS
  'The studio the caller''s manage screens act on: one they own, else one they administer, else one they work at (oldest first within each). At most one row.';
REVOKE ALL ON FUNCTION get_my_studio() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_my_studio() TO authenticated;
