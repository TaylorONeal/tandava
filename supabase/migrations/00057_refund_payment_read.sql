-- Let the cancel-class function read the card payment behind a queued refund.
--
-- cancel-class (LP-1d) runs as service_role and reads refund_requests with the
-- embedded transactions(stripe_payment_intent_id). 00046 removed every table
-- privilege on transactions from service_role and granted back only the direct
-- reads it listed; this embedded one was missed. BYPASSRLS does not bypass table
-- privileges, so the read fails and no refund is sent when a paid class is
-- cancelled.
--
-- Two columns only: the join key and the Stripe payment id. Amounts, members and
-- every write on transactions stay closed to service_role; those go through the
-- fulfillment and refund RPCs.
--
-- Idempotent. No data is changed.

GRANT SELECT (id, stripe_payment_intent_id) ON public.transactions TO service_role;
