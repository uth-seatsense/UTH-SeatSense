-- Historical bookings may contain groups of 2..5; new API requests validate
-- the current minimum of 6 (BookingCreate.participant_count) before insert.
-- Keep the database constraint compatible with historical rows.
BEGIN;

ALTER TABLE bookings
    DROP CONSTRAINT IF EXISTS ck_bookings_participant_count;

ALTER TABLE bookings
    ADD CONSTRAINT ck_bookings_participant_count
    CHECK (participant_count IS NULL OR participant_count >= 2);

COMMENT ON COLUMN bookings.participant_count IS
    'Historical rows may contain 2 or more; new requests require at least 6 and may not exceed room capacity.';

COMMIT;
