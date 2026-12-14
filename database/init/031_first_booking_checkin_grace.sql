-- Give first-turn bookings the same 15-minute post-start check-in grace as
-- follow-up bookings. Only still-booked records can have their deadline
-- extended; completed, cancelled, and no-show history remains unchanged.
BEGIN;

UPDATE bookings
SET checkin_deadline = LEAST(start_time + INTERVAL '15 minutes', end_time)
WHERE status = 'booked'
  AND booking_kind = 'first'
  AND checkin_deadline IS NOT NULL
  AND checkin_deadline <= start_time;

COMMIT;
