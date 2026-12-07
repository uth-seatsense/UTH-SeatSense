BEGIN;

SELECT pg_advisory_xact_lock(240058);

DO $$
DECLARE
    demo_room_id BIGINT;
BEGIN
    SELECT id
    INTO demo_room_id
    FROM rooms
    WHERE code = 'DEMO-CS1-TOPIC-01'
    FOR UPDATE;

    IF demo_room_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM count_events WHERE room_id = demo_room_id)
           OR EXISTS (SELECT 1 FROM counting_sessions WHERE room_id = demo_room_id)
           OR EXISTS (SELECT 1 FROM cv_count_records WHERE room_id = demo_room_id)
           OR EXISTS (SELECT 1 FROM occupancy_records WHERE room_id = demo_room_id)
        THEN
            RAISE EXCEPTION
                'Cannot delete DEMO-CS1-TOPIC-01 while room-counting records still reference it';
        END IF;

        DELETE FROM reservations WHERE room_id = demo_room_id;
        DELETE FROM bookings WHERE room_id = demo_room_id;
        DELETE FROM rooms WHERE id = demo_room_id;
    END IF;
END $$;

INSERT INTO schema_migrations (version)
VALUES ('023_remove_demo_cs1_topic_room')
ON CONFLICT (version) DO NOTHING;

COMMIT;
