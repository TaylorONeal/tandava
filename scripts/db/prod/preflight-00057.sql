-- Read-only preflight before apply-00057.sql. Changes nothing. Go only if stop_reason is null.
with s as (
  select
    current_user as run_as,
    to_regclass('public.refund_requests') is not null as refund_requests_exists,
    has_table_privilege('service_role', 'public.refund_requests', 'SELECT') as service_reads_refund_requests,
    has_table_privilege('service_role', 'public.transactions', 'SELECT') as service_reads_all_transactions,
    has_column_privilege('service_role', 'public.transactions', 'id', 'SELECT')
      and has_column_privilege('service_role', 'public.transactions', 'stripe_payment_intent_id', 'SELECT') as already_granted,
    (select count(*) from public.refund_requests where status in ('pending', 'failed')) as refunds_owed
)
select case
         when run_as <> 'postgres' then 'not running as postgres'
         when not refund_requests_exists then '00043 is absent'
         when not service_reads_refund_requests then 'service_role cannot read refund_requests; 00046 is not as expected'
         when service_reads_all_transactions then 'service_role can read all of transactions; 00046 is not applied'
         when already_granted then 'grant already present (00057 applied?)'
       end as stop_reason,
       s.*
from s;
