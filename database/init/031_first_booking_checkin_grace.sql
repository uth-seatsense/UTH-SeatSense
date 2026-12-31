-- Align active pre-bookings to a window from session start through 15 minutes
-- after it. In-session follow-up bookings keep their own creation-time window.
BEGIN;

UPDATE bookings
SET checkin_open_at = start_time,
    checkin_deadline = LEAST(start_time + INTERVAL '15 minutes', end_time)
WHERE status = 'booked'
  AND booking_kind = 'first';

COMMIT;
