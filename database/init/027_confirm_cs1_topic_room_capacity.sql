-- Confirm the two published CS1 topic-room capacities used by the 142-seat dashboard.
BEGIN;

SELECT pg_advisory_xact_lock(240027);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM rooms
        WHERE code = 'PCD1' AND capacity = 12 AND is_active AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Active PCD1 room with capacity 12 is required';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM rooms
        WHERE code = 'PCD2' AND capacity = 10 AND is_active AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Active PCD2 room with capacity 10 is required';
    END IF;
END $$;

UPDATE rooms
SET capacity_confirmed = TRUE
WHERE code IN ('PCD1', 'PCD2')
  AND (code = 'PCD1' AND capacity = 12 OR code = 'PCD2' AND capacity = 10)
  AND is_active AND status = 'active';

INSERT INTO schema_migrations (version)
VALUES ('027_confirm_cs1_topic_room_capacity')
ON CONFLICT (version) DO NOTHING;

COMMIT;
