-- 00055: guest bookings for priced classes follow the payment rule.
--
-- PRD-020: payment is collected when a guest waitlist promotion is accepted.
-- Until that flow exists, a guest booking with no pack, membership or
-- transaction stays on the waitlist for a priced class. Free classes (no price
-- or price 0) and paid bookings are unchanged. create_guest_booking also
-- counts checked-in guests and live seat holds, matching book_class.

-- True when this booking has nothing that pays for a priced class.
CREATE OR REPLACE FUNCTION booking_lacks_payment(p_booking_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT b.class_pack_id IS NULL
     AND b.membership_id IS NULL
     AND b.transaction_id IS NULL
     AND COALESCE(o.drop_in_price_cents, 0) > 0
  FROM bookings b
  JOIN class_occurrences co ON co.id = b.class_occurrence_id
  JOIN offerings o ON o.id = co.offering_id
  WHERE b.id = p_booking_id;
$$;
REVOKE ALL ON FUNCTION booking_lacks_payment(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION booking_lacks_payment(UUID) TO service_role;

CREATE OR REPLACE FUNCTION promote_waitlist(p_occurrence_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_capacity INTEGER;
  v_cancelled BOOLEAN;
  v_taken INTEGER;
  v_promoted INTEGER := 0;
  r RECORD;
BEGIN
  -- Same lock book_class takes, so promotion and new bookings cannot interleave.
  SELECT capacity, COALESCE(is_cancelled, FALSE) INTO v_capacity, v_cancelled
    FROM class_occurrences WHERE id = p_occurrence_id FOR UPDATE;
  IF NOT FOUND OR v_cancelled THEN RETURN 0; END IF;

  SELECT count(*) INTO v_taken FROM bookings
  WHERE class_occurrence_id = p_occurrence_id AND status IN ('confirmed', 'checked_in');

  FOR r IN
    SELECT id FROM bookings
    WHERE class_occurrence_id = p_occurrence_id AND status = 'waitlisted'
    ORDER BY waitlist_position NULLS LAST, created_at
  LOOP
    EXIT WHEN v_taken + held_seats(p_occurrence_id, NULL) >= v_capacity;
    -- A waitlist claim with no payment for a priced class stays waitlisted.
    CONTINUE WHEN booking_lacks_payment(r.id);
    BEGIN
      UPDATE bookings SET status = 'confirmed', waitlist_position = NULL WHERE id = r.id;
      v_taken := v_taken + 1;
      v_promoted := v_promoted + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'waitlist promotion skipped booking %: %', r.id, SQLERRM;
    END;
  END LOOP;

  RETURN v_promoted;
END;
$$;
REVOKE ALL ON FUNCTION promote_waitlist(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION promote_waitlist(UUID) TO service_role;

CREATE OR REPLACE FUNCTION create_guest_booking(
  p_occurrence_id UUID,
  p_profile_id UUID,
  p_transaction_id UUID DEFAULT NULL
)
RETURNS bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_occ class_occurrences%ROWTYPE;
  v_price INTEGER;
  v_status booking_status;
  v_position INTEGER := NULL;
  v_booking bookings%ROWTYPE;
  v_unpaid BOOLEAN;
  v_held INTEGER;
BEGIN
  -- Lock the occurrence so concurrent claims serialize on the capacity check.
  SELECT * INTO v_occ FROM class_occurrences WHERE id = p_occurrence_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found';
  END IF;
  IF v_occ.is_cancelled THEN
    RAISE EXCEPTION 'Class is cancelled';
  END IF;
  IF v_occ.starts_at <= NOW() THEN
    RAISE EXCEPTION 'Class has already started';
  END IF;

  -- Idempotent on retry: return the existing row (see 00019).
  SELECT * INTO v_booking FROM bookings
    WHERE class_occurrence_id = p_occurrence_id
      AND profile_id = p_profile_id
      AND status NOT IN ('cancelled', 'late_cancel');
  IF FOUND THEN
    RETURN v_booking;
  END IF;

  SELECT drop_in_price_cents INTO v_price FROM offerings WHERE id = v_occ.offering_id;
  v_unpaid := p_transaction_id IS NULL AND COALESCE(v_price, 0) > 0;

  -- A paid booking already passed its seat hold; a free claim must leave held seats alone.
  v_held := 0;
  IF p_transaction_id IS NULL THEN
    v_held := held_seats(p_occurrence_id, NULL);
  END IF;

  IF NOT v_unpaid
     AND COALESCE(v_occ.booked_count, 0) + COALESCE(v_occ.checked_in_count, 0) + v_held < v_occ.capacity THEN
    v_status := 'confirmed';
  ELSE
    v_status := 'waitlisted';
    SELECT COALESCE(MAX(waitlist_position), 0) + 1 INTO v_position
    FROM bookings
    WHERE class_occurrence_id = p_occurrence_id AND status = 'waitlisted';
  END IF;

  INSERT INTO bookings (studio_id, class_occurrence_id, profile_id, status, waitlist_position, transaction_id)
    VALUES (v_occ.studio_id, p_occurrence_id, p_profile_id, v_status, v_position, p_transaction_id)
    RETURNING * INTO v_booking;

  RETURN v_booking;
END;
$$;
COMMENT ON FUNCTION create_guest_booking(UUID, UUID, UUID) IS
  'Creates a booking for a guest profile with no entitlement, re-checking capacity and live seat holds under a row lock. A priced class is confirmed only with a transaction; otherwise the guest is waitlisted. Idempotent per (occurrence, profile). Service-role only: it trusts p_profile_id. See PRD-020 and 00055.';
REVOKE ALL ON FUNCTION create_guest_booking(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION create_guest_booking(UUID, UUID, UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION create_guest_booking(UUID, UUID, UUID) TO service_role;
