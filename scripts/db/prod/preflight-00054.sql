-- Read-only preflight before apply-00054.sql. Changes nothing.
-- One statement, so the Supabase SQL editor shows the whole result (it shows only
-- the last statement of a multi-statement paste).
-- Go only if stop_reason is null. Record the full row either way.
with s as (
  select
    current_user as run_as,
    -- the guard trusts roles with BYPASSRLS or superuser; set_studio_charges_enabled
    -- (Stripe webhook) runs as its owner, so that owner must qualify or the webhook breaks
    (select rolbypassrls or rolsuper from pg_roles where rolname = 'postgres') as postgres_trusted,
    (select r.rolbypassrls or r.rolsuper from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = to_regprocedure('public.set_studio_charges_enabled(text,boolean,boolean)')) as charges_fn_owner_trusted,
    to_regprocedure('public.audit_logs_append_only()') is not null as m53,
    -- 00046 in place: the browser role already cannot write the payout column
    not has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'UPDATE') as m46_acl_in_place,
    to_regprocedure('public.studios_stripe_fields_guard()') is not null as guard_fn_exists,
    exists (select 1 from pg_trigger where tgrelid = 'public.studios'::regclass
            and tgname = 'studios_stripe_fields_guard') as guard_trigger_exists,
    (select string_agg(tgname, ',' order by tgname) from pg_trigger
      where tgrelid = 'public.studios'::regclass and not tgisinternal) as studio_triggers,
    (select count(*) from public.studios where stripe_account_id is not null) as studios_with_stripe_account
)
select case
         when run_as <> 'postgres' then 'not running as postgres'
         when not postgres_trusted then 'postgres has neither BYPASSRLS nor superuser; the guard would block migrations and definer functions'
         when not coalesce(charges_fn_owner_trusted, false) then 'set_studio_charges_enabled missing or owned by an untrusted role; the webhook would break'
         when not m53 then '00053 is absent'
         when not m46_acl_in_place then '00046 is not applied (authenticated can UPDATE stripe_account_id); apply it first'
         when guard_fn_exists or guard_trigger_exists then 'guard already present (00054 applied?)'
       end as stop_reason,
       s.*
from s;
