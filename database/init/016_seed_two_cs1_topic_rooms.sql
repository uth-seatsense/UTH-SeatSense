-- Ensure the booking catalog has the two CS1 topic rooms shown by the web UI.
-- Safe to apply on both a fresh database and an existing persistent volume.
BEGIN;

SELECT pg_advisory_xact_lock(240058);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM rooms WHERE code = 'DEMO-CS1-TOPIC-01')
       AND NOT EXISTS (SELECT 1 FROM rooms WHERE code = 'PCD1') THEN
        UPDATE rooms
        SET code = 'PCD1'
        WHERE code = 'DEMO-CS1-TOPIC-01';
    END IF;
END $$;

UPDATE rooms
SET name = U&'Ph\00F2ng chuy\00EAn \0111\1EC1 1',
    room_type = 'topic_room',
    is_active = TRUE,
    status = 'active',
    capacity = 12,
    building = 'CS1',
    location = U&'T\1EA7ng 2, Khu A',
    campus_id = (SELECT campus_id FROM campuses WHERE code = 'CS1')
WHERE code = 'PCD1';

INSERT INTO rooms (
    code, name, room_type, building, capacity, capacity_confirmed,
    is_active, location, status, campus_id
)
SELECT
    'PCD1', U&'Ph\00F2ng chuy\00EAn \0111\1EC1 1', 'topic_room', 'CS1', 12, TRUE,
    TRUE, U&'T\1EA7ng 2, Khu A', 'active', campus.campus_id
FROM campuses AS campus
WHERE campus.code = 'CS1'
  AND NOT EXISTS (SELECT 1 FROM rooms WHERE code = 'PCD1');

INSERT INTO rooms (
    code, name, room_type, building, capacity, capacity_confirmed,
    is_active, location, status, campus_id
)
SELECT
    'PCD2', U&'Ph\00F2ng chuy\00EAn \0111\1EC1 2', 'topic_room', 'CS1', 10, TRUE,
    TRUE, U&'T\1EA7ng 2, Khu A', 'active', campus.campus_id
FROM campuses AS campus
WHERE campus.code = 'CS1'
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    room_type = EXCLUDED.room_type,
    building = EXCLUDED.building,
    capacity = EXCLUDED.capacity,
    capacity_confirmed = TRUE,
    is_active = TRUE,
    location = EXCLUDED.location,
    status = 'active',
    campus_id = EXCLUDED.campus_id;

UPDATE rooms
SET name = U&'Ph\00F2ng chuy\00EAn \0111\1EC1 1',
    room_type = 'topic_room',
    is_active = TRUE,
    status = 'active',
    capacity = 12,
    capacity_confirmed = TRUE,
    building = 'CS1',
    location = U&'T\1EA7ng 2, Khu A',
    campus_id = (SELECT campus_id FROM campuses WHERE code = 'CS1')
WHERE code = 'PCD1';

INSERT INTO schema_migrations (version)
VALUES ('016_seed_two_cs1_topic_rooms')
ON CONFLICT (version) DO NOTHING;

COMMIT;
