\i helpers.sql
BEGIN;
CREATE FUNCTION pg_temp.visit(studio uuid, person uuid, visit_day date,
  booked_as booking_status DEFAULT 'checked_in', cancelled boolean DEFAULT false,
  local_time time DEFAULT '09:00') RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  start_time timestamptz := (visit_day + local_time) AT TIME ZONE 'America/Chicago';
  occurrence uuid;
BEGIN
  INSERT INTO class_occurrences (studio_id, offering_id, location_id, starts_at, ends_at, is_cancelled)
    SELECT studio, offering_id, location_id, start_time, start_time + interval '1 hour', cancelled
    FROM class_occurrences WHERE studio_id = studio LIMIT 1 RETURNING id INTO occurrence;
  INSERT INTO bookings (studio_id, class_occurrence_id, profile_id, status, checked_in_at)
    VALUES (studio, occurrence, person, booked_as, CASE WHEN booked_as = 'checked_in' THEN start_time END);
END $$;

DO $$
DECLARE
  a uuid := pg_temp.id('studio_a');
  b uuid := pg_temp.id('studio_b');
  owner_id uuid := pg_temp.id('staff_a');
  p uuid := pg_temp.id('student_a1');
  q uuid := pg_temp.id('student_a2');
  d date := (now() AT TIME ZONE 'America/Chicago')::date;
  r record;
  who uuid;
  call_sql text := format('SELECT * FROM public.get_first_visit_returns(%L)', a);
BEGIN
  PERFORM pg_temp.as_anon();
  PERFORM pg_temp.expect_denied(call_sql, 'RETURN-01');
  RESET ROLE;
  FOREACH who IN ARRAY ARRAY[p, pg_temp.id('staff_b')] LOOP
    PERFORM pg_temp.as_user(who);
    PERFORM pg_temp.expect_denied(call_sql, 'RETURN-02');
    RESET ROLE;
  END LOOP;
  UPDATE studio_staff SET role = 'teacher' WHERE profile_id = owner_id;
  PERFORM pg_temp.as_user(owner_id);
  PERFORM pg_temp.expect_denied(call_sql, 'RETURN-03');
  RESET ROLE;
  UPDATE studio_staff SET role = 'admin', is_active = false WHERE profile_id = owner_id;
  PERFORM pg_temp.as_user(owner_id);
  PERFORM pg_temp.expect_denied(call_sql, 'RETURN-04');
  RESET ROLE;
  UPDATE studio_staff SET is_active = true WHERE profile_id = owner_id;
  PERFORM pg_temp.as_user(owner_id);
  SELECT * INTO STRICT r FROM get_first_visit_returns(a);
  RESET ROLE;
  PERFORM pg_temp.ok(r.first_visits = 0 AND r.returned IS NULL AND r.pending = 0,
    'RETURN-05', 'active admin, no history gives no rate');

  UPDATE studio_staff SET role = 'owner' WHERE profile_id = owner_id;
  -- Two different UTC dates on the same local day.
  PERFORM pg_temp.visit(a, p, d-44);
  PERFORM pg_temp.visit(a, p, d-44, local_time => '22:00');
  PERFORM pg_temp.visit(a, p, d-41, cancelled => true);
  PERFORM pg_temp.visit(a, p, d-40, 'no_show');
  PERFORM pg_temp.visit(a, p, d-39, 'waitlisted');
  PERFORM pg_temp.visit(a, p, d-38, 'cancelled');
  PERFORM pg_temp.visit(a, p, d-29);
  PERFORM pg_temp.visit(b, p, d-60);
  PERFORM pg_temp.as_user(owner_id);
  SELECT * INTO STRICT r FROM get_first_visit_returns(a);
  RESET ROLE;
  PERFORM pg_temp.ok(r.first_visits = 1 AND r.returned = 0 AND r.cohort_start = d-44 AND r.cohort_end = d-15,
    'RETURN-06', 'same day, nonattendance, cancelled class, other studio and day 15 do not count');

  PERFORM pg_temp.visit(a, p, d-30);
  PERFORM pg_temp.visit(a, q, d-30, 'confirmed');
  PERFORM pg_temp.as_user(owner_id);
  SELECT * INTO STRICT r FROM get_first_visit_returns(a);
  RESET ROLE;
  PERFORM pg_temp.ok(r.first_visits = 1 AND r.returned = 1, 'RETURN-07', 'day 14 counts, booking alone does not');

  PERFORM pg_temp.visit(a, q, d-14);
  PERFORM pg_temp.visit(a, p, d-31);
  PERFORM pg_temp.as_user(owner_id);
  SELECT * INTO STRICT r FROM get_first_visit_returns(a);
  RESET ROLE;
  PERFORM pg_temp.ok(r.pending = 1 AND r.first_visits = 1 AND r.returned = 1,
    'RETURN-08', 'day 14 is still in progress, multiple returns count once');

  PERFORM pg_temp.visit(a, q, d-15);
  PERFORM pg_temp.visit(a, p, d-45);
  PERFORM pg_temp.as_user(owner_id);
  SELECT * INTO STRICT r FROM get_first_visit_returns(a);
  RESET ROLE;
  PERFORM pg_temp.ok(r.first_visits = 1 AND r.pending = 0 AND r.returned = 1,
    'RETURN-09', 'day 15 has matured, earlier history prevents a false first visit');

  UPDATE bookings SET checked_in_at = NULL WHERE profile_id = q;
  PERFORM pg_temp.as_user(owner_id);
  SELECT * INTO STRICT r FROM get_first_visit_returns(a);
  RESET ROLE;
  PERFORM pg_temp.ok(r.first_visits IS NULL AND r.returned IS NULL AND r.pending IS NULL,
    'RETURN-10', 'undated attendance cannot support a count');
END $$;
ROLLBACK;
