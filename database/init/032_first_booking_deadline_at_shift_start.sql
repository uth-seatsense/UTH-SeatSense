-- Restore the agreed first-turn rule: check-in is allowed from 15 minutes
-- before the shift through the exact shift start, with no post-start grace.
BEGIN;

UPDATE bookings
SET checkin_deadline = start_time
WHERE status = 'booked'
  AND booking_kind = 'first'
  AND checkin_deadline > start_time;

COMMIT;
