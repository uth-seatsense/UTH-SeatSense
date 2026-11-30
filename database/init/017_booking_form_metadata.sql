-- Optional metadata keeps existing API clients and historical rows compatible.
-- Identity and access control continue to use the authenticated user_id.
BEGIN;
SELECT pg_advisory_xact_lock(240077);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS student_code TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS purpose VARCHAR(32);
INSERT INTO schema_migrations (version)
VALUES ('017_booking_form_metadata')
ON CONFLICT (version) DO NOTHING;
COMMIT;
