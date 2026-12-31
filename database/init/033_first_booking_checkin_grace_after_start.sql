-- A pre-booked session opens its 15-minute check-in window at the session
-- start. In-session follow-up bookings keep the deadline set at booking time.
BEGIN;

UPDATE bookings
SET checkin_open_at = start_time,
    checkin_deadline = LEAST(start_time + INTERVAL '15 minutes', end_time)
WHERE status = 'booked'
  AND booking_kind = 'first';

COMMIT;
