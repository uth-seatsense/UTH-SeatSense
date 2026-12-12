ALTER TABLE bookings ADD COLUMN IF NOT EXISTS booking_kind VARCHAR(20) NOT NULL DEFAULT 'first';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checkin_open_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checkin_deadline TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS released_by VARCHAR(20);

UPDATE bookings SET booking_kind = CASE WHEN created_at >= start_time THEN 'follow_up' ELSE 'first' END
WHERE checkin_deadline IS NULL;
UPDATE bookings SET checkin_open_at = CASE WHEN booking_kind = 'follow_up' THEN created_at ELSE GREATEST(created_at, start_time - INTERVAL '15 minutes') END
WHERE checkin_open_at IS NULL;
UPDATE bookings SET checkin_deadline = CASE WHEN booking_kind = 'follow_up' THEN LEAST(created_at + INTERVAL '15 minutes', end_time) ELSE start_time END
WHERE checkin_deadline IS NULL;

CREATE TABLE IF NOT EXISTS notifications (
    notification_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    booking_id INTEGER REFERENCES bookings(booking_id) ON DELETE SET NULL,
    notification_type VARCHAR(40) NOT NULL,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at TIMESTAMPTZ,
    CONSTRAINT uq_notification_booking_type UNIQUE (booking_id, notification_type)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
