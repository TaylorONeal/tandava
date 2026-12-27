-- Read-only. Proceed only with a null stop_reason and a coordinated traffic hold.
WITH checks AS (
  SELECT current_user = 'postgres' AS correct_role,
    has_table_privilege('service_role', 'public.refund_requests', 'SELECT')
      AND has_table_privilege('service_role', 'public.refund_requests', 'UPDATE') AS queue_access,
    has_any_column_privilege('service_role', 'public.transactions', 'SELECT') AS existing_read,
    has_any_column_privilege('service_role', 'public.transactions', 'INSERT, UPDATE')
      OR has_table_privilege('service_role', 'public.transactions', 'DELETE, TRUNCATE') AS existing_write,
    has_any_column_privilege('anon', 'public.transactions', 'SELECT')
      OR has_any_column_privilege('authenticated', 'public.transactions', 'SELECT') AS browser_read,
    (SELECT count(*) FROM public.refund_requests WHERE status IN ('pending', 'failed')) AS outstanding
)
SELECT CASE
  WHEN correct_role IS NOT TRUE THEN 'run as postgres'
  WHEN queue_access IS NOT TRUE THEN 'check refund queue privileges'
  WHEN existing_read IS NOT FALSE THEN 'grant already present or unexpected transaction access'
  WHEN existing_write IS NOT FALSE OR browser_read IS NOT FALSE THEN 'unexpected transaction privileges'
  WHEN outstanding > 0 THEN 'reconcile outstanding requests before rollout'
END AS stop_reason, checks.*
FROM checks;
