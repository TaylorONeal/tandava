-- Read-only check after apply-00057.sql. Expect every column true (6 checks).
select
  has_column_privilege('service_role', 'public.transactions', 'id', 'SELECT') as service_reads_id,
  has_column_privilege('service_role', 'public.transactions', 'stripe_payment_intent_id', 'SELECT') as service_reads_payment_intent,
  (select count(*) = 2 from pg_attribute a
    where a.attrelid = 'public.transactions'::regclass and a.attnum > 0 and not a.attisdropped
      and has_column_privilege('service_role', a.attrelid, a.attnum, 'SELECT')) as service_reads_nothing_else,
  not has_any_column_privilege('service_role', 'public.transactions', 'INSERT, UPDATE')
    and not has_table_privilege('service_role', 'public.transactions', 'DELETE') as service_cannot_write,
  not has_column_privilege('anon', 'public.transactions', 'stripe_payment_intent_id', 'SELECT') as anon_cannot_read,
  not has_column_privilege('authenticated', 'public.transactions', 'stripe_payment_intent_id', 'SELECT') as members_cannot_read;
