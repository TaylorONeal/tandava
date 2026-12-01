-- Read-only preflight before apply-00046.sql. Changes nothing.
-- One statement, so the Supabase SQL editor shows the whole result (it shows only
-- the last statement of a multi-statement paste).
-- Go only if stop_reason is null. Record the full row either way.
with s as (
  select
    current_user as run_as,
    exists (select 1 from pg_proc where proname = 'check_in_teaching_booking')
      and exists (select 1 from pg_proc where proname = 'check_in_booking') as m44,
    to_regclass('public.account_deletion_requests') is not null as m47,
    to_regclass('public.account_deletion_reviews') is not null as m48,
    to_regclass('public.account_deletion_executions') is not null as m49,
    exists (select 1 from information_schema.columns where table_schema = 'public'
            and table_name = 'offerings' and column_name = 'purchase_scope') as m50,
    to_regprocedure('public.check_in_with_pass(text)') is not null as m52,
    to_regprocedure('public.audit_logs_append_only()') is not null as m53,
    -- the finding, live
    has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'UPDATE') as auth_can_update_acct,
    has_column_privilege('authenticated', 'public.studios', 'stripe_charges_enabled', 'UPDATE') as auth_can_update_charges,
    has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'SELECT') as auth_can_select_acct,
    -- broad legacy grants live (what 00046 narrows)
    has_table_privilege('authenticated', 'public.stripe_events', 'SELECT') as auth_can_select_stripe_events,
    has_table_privilege('authenticated', 'public.transactions', 'SELECT') as auth_can_select_transactions,
    (select count(*) from pg_tables where schemaname = 'public') as public_tables,
    (select string_agg(distinct tableowner, ',') from pg_tables where schemaname = 'public') as table_owners,
    (select string_agg(defaclrole::regrole::text || ':' || defaclobjtype::text, ',' order by 1)
       from pg_default_acl where defaclnamespace = 'public'::regnamespace) as default_acl_creators
)
select case
         when run_as <> 'postgres' then 'not running as postgres'
         when not m44 then '00044 is absent'
         when not m53 then '00053 is absent (bundle assumes 00047-00053 are applied)'
         when not auth_can_update_acct then 'authenticated already cannot UPDATE stripe_account_id (00046 applied?)'
         when table_owners <> 'postgres' then 'public tables have an owner other than postgres'
       end as stop_reason,
       s.*
from s;
