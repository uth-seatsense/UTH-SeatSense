BEGIN;

ALTER TABLE bookings
    DROP CONSTRAINT IF EXISTS ck_bookings_participant_count;

-- Preserve smaller historical groups. New requests enforce >= 7 in the API,
-- with the upper limit checked against the selected room's capacity.
ALTER TABLE bookings
    ADD CONSTRAINT ck_bookings_participant_count
    CHECK (participant_count IS NULL OR participant_count >= 2);

COMMENT ON COLUMN bookings.participant_count IS
    'New bookings require at least 7 participants, up to room capacity. Smaller historical groups are retained.';

INSERT INTO schema_migrations (version)
VALUES ('021_booking_group_size')
ON CONFLICT (version) DO NOTHING;

COMMIT;
