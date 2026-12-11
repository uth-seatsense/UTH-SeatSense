-- Fixed, adjacent two-hour library shifts no longer need an extra gap.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS no_overlapping_bookings;
ALTER TABLE bookings ADD CONSTRAINT no_overlapping_bookings
    EXCLUDE USING gist (
        room_id WITH =,
        tsrange(start_time AT TIME ZONE 'UTC', end_time AT TIME ZONE 'UTC', '[)') WITH &&
    )
    WHERE (status IN ('booked', 'checked_in'));
COMMENT ON CONSTRAINT no_overlapping_bookings ON bookings IS
    'Fixed adjacent two-hour shifts may touch at their boundaries; cancelled and no_show bookings release their time.';
COMMIT;
