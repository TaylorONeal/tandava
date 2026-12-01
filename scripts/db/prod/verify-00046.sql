-- Read-only check after apply-00046.sql. Expect every column true (16 checks).
-- One statement, so the Supabase SQL editor shows the whole result.
select
  -- the audit finding: the browser roles can no longer touch the payout columns
  not has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'UPDATE') as auth_cannot_update_acct,
  not has_column_privilege('authenticated', 'public.studios', 'stripe_charges_enabled', 'UPDATE') as auth_cannot_update_charges,
  not has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'SELECT') as auth_cannot_select_acct,
  not has_column_privilege('authenticated', 'public.studios', 'stripe_onboarding_complete', 'UPDATE') as auth_cannot_update_onboarding,
  not has_column_privilege('anon', 'public.studios', 'stripe_account_id', 'UPDATE') as anon_cannot_update_acct,
  not has_column_privilege('authenticated', 'public.profiles', 'email', 'UPDATE') as auth_cannot_update_profile_email,
  -- the owner settings and profile paths still work
  has_column_privilege('authenticated', 'public.studios', 'name', 'UPDATE') as auth_can_update_name,
  has_column_privilege('authenticated', 'public.studios', 'name', 'SELECT') as auth_can_select_name,
  has_column_privilege('authenticated', 'public.profiles', 'first_name', 'UPDATE') as auth_can_update_profile_name,
  -- the server (stripe-connect, stripe-webhook, onboarding) keeps its access
  has_column_privilege('service_role', 'public.studios', 'stripe_account_id', 'UPDATE') as service_can_update_acct,
  has_column_privilege('service_role', 'public.studios', 'stripe_account_id', 'SELECT') as service_can_select_acct,
  has_column_privilege('service_role', 'public.bookings', 'id', 'SELECT') as service_can_select_bookings,
  has_function_privilege('authenticated', 'public.get_my_studio()', 'EXECUTE') as auth_can_get_my_studio,
  -- 00053's grants survived (team changes in the onboarding function)
  has_table_privilege('service_role', 'public.audit_logs', 'INSERT')
    and has_table_privilege('service_role', 'public.audit_logs', 'SELECT')
    and not has_table_privilege('service_role', 'public.audit_logs', 'UPDATE') as m53_audit_grants_intact,
  has_column_privilege('service_role', 'public.class_occurrences', 'teacher_id', 'UPDATE') as m53_teacher_handback_intact,
  -- nothing else moved
  to_regprocedure('public.check_in_with_pass(text)') is not null as m52_still_there;
