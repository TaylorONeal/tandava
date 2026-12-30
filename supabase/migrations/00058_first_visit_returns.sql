-- One studio, one fixed cohort. No individual records or adjustable date filters.
CREATE FUNCTION public.get_first_visit_returns(p_studio_id uuid)
RETURNS TABLE (cohort_start date, cohort_end date, first_visits bigint, returned bigint, pending bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  zone_name text;
  today date;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.studio_staff ss
    WHERE ss.studio_id = p_studio_id AND ss.profile_id = auth.uid()
      AND ss.is_active AND ss.role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'Studio access required' USING ERRCODE = '42501';
  END IF;

  SELECT s.timezone INTO STRICT zone_name FROM public.studios s WHERE s.id = p_studio_id;
  today := (now() AT TIME ZONE zone_name)::date;

  -- Use the class date, even when the door scan was before local midnight.
  -- Day 14 must have ended. Look back through all available history before
  -- restricting first visits to the most recent 30 fully observed start dates.
  RETURN QUERY
  WITH visits AS (
    SELECT b.profile_id, (o.starts_at AT TIME ZONE zone_name)::date AS day,
           b.checked_in_at IS NULL OR b.checked_in_at > now() OR o.is_cancelled IS NULL AS uncertain
    FROM public.bookings b
    JOIN public.class_occurrences o ON o.id = b.class_occurrence_id AND o.studio_id = b.studio_id
    WHERE b.studio_id = p_studio_id AND b.status = 'checked_in'
      AND o.is_cancelled IS NOT TRUE AND o.starts_at <= now()
  ), first_days AS (
    SELECT profile_id, min(day) AS first_day FROM visits GROUP BY profile_id
  ), per_profile AS (
    SELECT f.profile_id, f.first_day, bool_or(v.uncertain) AS uncertain,
           bool_or(v.day BETWEEN f.first_day + 1 AND f.first_day + 14) AS repeated
    FROM first_days f JOIN visits v USING (profile_id)
    GROUP BY f.profile_id, f.first_day
  ), counts AS (
    SELECT bool_or(uncertain) AS incomplete,
           count(*) FILTER (WHERE first_day BETWEEN today - 44 AND today - 15) AS mature,
           count(*) FILTER (WHERE first_day BETWEEN today - 44 AND today - 15 AND repeated) AS repeats,
           count(*) FILTER (WHERE first_day > today - 15) AS recent
    FROM per_profile
  )
  SELECT today - 44, today - 15,
         CASE WHEN incomplete IS NOT TRUE THEN mature END,
         CASE WHEN incomplete IS NOT TRUE AND mature > 0 THEN repeats END,
         CASE WHEN incomplete IS NOT TRUE THEN recent END
  FROM counts;
END;
$$;

REVOKE ALL ON FUNCTION public.get_first_visit_returns(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_first_visit_returns(uuid) TO authenticated;
