\i helpers.sql
-- Guest waitlist and payment (00055). occ_a_open: capacity 1, drop-in 2200.

DO $$
DECLARE b bookings; g bookings; f bookings; p bookings; txn uuid; st text;
BEGIN
  -- GWP-01: a guest claim on a full priced class is waitlisted.
  PERFORM pg_temp.as_user(pg_temp.id('student_a1'));
  b := book_class(pg_temp.id('occ_a_open'), 'class_pack', pg_temp.id('pack_a1'));
  EXECUTE 'RESET ROLE';
  g := create_guest_booking(pg_temp.id('occ_a_open'), pg_temp.id('student_a2'), NULL);
  PERFORM pg_temp.ok(g.status::text = 'waitlisted', 'GWP-01', 'guest claim on a full priced class is waitlisted');

  -- GWP-02: an on-time cancel does not confirm an unpaid guest claim.
  PERFORM pg_temp.as_user(pg_temp.id('student_a1'));
  b := cancel_booking(b.id);
  EXECUTE 'RESET ROLE';
  PERFORM promote_waitlist(pg_temp.id('occ_a_open'));
  SELECT status::text INTO STRICT st FROM bookings WHERE id = g.id;
  PERFORM pg_temp.ok(st = 'waitlisted', 'GWP-02', 'unpaid guest stays waitlisted after a seat opens, got ' || st);

  -- GWP-03: an unpaid guest claim never comes back confirmed for a priced class, even with a free seat.
  g := create_guest_booking(pg_temp.id('occ_b_open'), pg_temp.id('student_b1'), NULL);
  PERFORM pg_temp.ok(g.status::text = 'waitlisted', 'GWP-03', 'unpaid guest on an open priced class is waitlisted');

  -- GWP-04: a paid guest booking on an open priced class is confirmed.
  DELETE FROM bookings WHERE id = g.id;
  INSERT INTO transactions (studio_id, profile_id, type, amount_cents)
    VALUES (pg_temp.id('studio_b'), pg_temp.id('student_b1'), 'drop_in', 2000) RETURNING id INTO txn;
  p := create_guest_booking(pg_temp.id('occ_b_open'), pg_temp.id('student_b1'), txn);
  PERFORM pg_temp.ok(p.status::text = 'confirmed', 'GWP-04', 'paid guest booking is confirmed');

  -- GWP-05: a free class still books outright.
  DELETE FROM bookings WHERE id = p.id;
  UPDATE offerings SET drop_in_price_cents = 0 WHERE id = 'bbbbbbbb-2000-0000-0000-000000000001';
  f := create_guest_booking(pg_temp.id('occ_b_open'), pg_temp.id('student_b1'), NULL);
  PERFORM pg_temp.ok(f.status::text = 'confirmed', 'GWP-05', 'free class guest booking is confirmed');

  -- GWP-06: checked-in guests count toward capacity, so a free claim cannot overbook.
  UPDATE class_occurrences SET capacity = 1 WHERE id = pg_temp.id('occ_b_open');
  UPDATE bookings SET status = 'checked_in' WHERE id = f.id;
  INSERT INTO auth.users (id, email) VALUES ('b2000000-0000-0000-0000-0000000000b2', 'student-b2@test.dev');
  g := create_guest_booking(pg_temp.id('occ_b_open'), 'b2000000-0000-0000-0000-0000000000b2', NULL);
  PERFORM pg_temp.ok(g.status::text = 'waitlisted', 'GWP-06', 'checked-in seat counts toward capacity, got ' || g.status::text);
END $$;
