-- Test studio and class pack for the local Stripe smoke stack only
-- (scripts/smoke/local-stack.sh). Never run against a hosted project.
-- Prints the class pack type id on its last line.
INSERT INTO public.studios (id, name, slug, timezone, currency)
VALUES ('5e0e0000-0000-4000-8000-000000000001', 'Smoke Test Studio', 'smoke-test-studio', 'America/Chicago', 'USD')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.class_pack_types (id, studio_id, name, class_count, price_cents, validity_days)
VALUES ('5e0e0000-0000-4000-8000-000000000002', '5e0e0000-0000-4000-8000-000000000001', 'Smoke 5 pack', 5, 8000, 90)
ON CONFLICT (id) DO NOTHING;

SELECT id FROM public.class_pack_types WHERE id = '5e0e0000-0000-4000-8000-000000000002';
