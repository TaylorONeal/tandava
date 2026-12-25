-- Seed for scripts/smoke/fixture.sh: marks the local database as disposable, adds one
-- studio and one class pack, and prints the pack id. Synthetic data only.
COMMENT ON DATABASE postgres IS 'tandava-stripe-smoke-disposable';

WITH studio AS (
  INSERT INTO public.studios (name, slug, currency)
  VALUES ('Stripe smoke studio', 'stripe-smoke', 'USD')
  RETURNING id
)
INSERT INTO public.class_pack_types (studio_id, name, class_count, price_cents, validity_days, is_active)
SELECT id, 'Smoke 5-class pack', 5, 8000, 90, TRUE FROM studio
RETURNING id;
