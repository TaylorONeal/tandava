-- Read-only check after apply-00054.sql. Expect every column true (10 checks).
-- One statement, so the Supabase SQL editor shows the whole result.
select
  -- the guard is in place and fires on insert and update
  to_regprocedure('public.studios_stripe_fields_guard()') is not null as guard_fn_exists,
  exists (select 1 from pg_trigger t
           where t.tgrelid = 'public.studios'::regclass and t.tgname = 'studios_stripe_fields_guard'
             and t.tgenabled = 'O'
             and t.tgtype & 2 = 2    -- BEFORE
             and t.tgtype & 1 = 1    -- FOR EACH ROW
             and t.tgtype & 4 = 4    -- INSERT
             and t.tgtype & 16 = 16  -- UPDATE
             and t.tgfoid = to_regprocedure('public.studios_stripe_fields_guard()')) as guard_trigger_before_insert_update,
  -- hardened like every other trigger helper
  exists (select 1 from pg_proc p where p.oid = to_regprocedure('public.studios_stripe_fields_guard()')
           and not p.prosecdef
           and exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')) as guard_invoker_with_pinned_path,
  not has_function_privilege('anon', 'public.studios_stripe_fields_guard()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.studios_stripe_fields_guard()', 'EXECUTE') as guard_not_api_callable,
  -- the roles the guard trusts still qualify
  exists (select 1 from pg_roles where rolname = 'postgres' and (rolbypassrls or rolsuper)) as postgres_trusted,
  exists (select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
           where p.oid = to_regprocedure('public.set_studio_charges_enabled(text,boolean,boolean)')
             and (r.rolbypassrls or r.rolsuper)) as webhook_rpc_owner_trusted,
  has_function_privilege('service_role', 'public.set_studio_charges_enabled(text,boolean,boolean)', 'EXECUTE') as service_can_run_webhook_rpc,
  -- 00046's column lock is unchanged, and owners can still save settings
  not has_column_privilege('authenticated', 'public.studios', 'stripe_account_id', 'UPDATE') as m46_acl_still_in_place,
  has_column_privilege('authenticated', 'public.studios', 'name', 'UPDATE') as auth_can_update_name,
  has_column_privilege('service_role', 'public.studios', 'stripe_account_id', 'UPDATE') as service_can_update_acct;
