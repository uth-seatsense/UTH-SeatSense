-- SEAT-59: PostgreSQL's exclusion constraint is the final concurrency guard.
-- The canonical schema is created by 006/008; this ordered init migration
-- installs the same invariant on a clean Docker volume after room/status setup.
BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE bookings
    DROP CONSTRAINT IF EXISTS no_overlapping_bookings;

-- The range is expanded by the configured 15-minute setup gap. Since the
-- exclusion predicate includes only booked/checked_in, cancelled/no_show rows
-- release their interval and a no-show's remaining period can be rebooked.
ALTER TABLE bookings
    ADD CONSTRAINT no_overlapping_bookings
    EXCLUDE USING gist (
        room_id WITH =,
        tsrange(
            start_time AT TIME ZONE 'UTC',
            (end_time AT TIME ZONE 'UTC') + INTERVAL '15 minutes',
            '[)'
        ) WITH &&
    )
    WHERE (status IN ('booked', 'checked_in'));

COMMENT ON CONSTRAINT no_overlapping_bookings ON bookings IS
    'SEAT-59: Active bookings on one room require a 15-minute preparation gap; cancelled and no_show bookings release their time.';

COMMIT;
