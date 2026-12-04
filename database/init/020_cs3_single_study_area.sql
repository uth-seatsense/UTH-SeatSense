BEGIN;

SELECT pg_advisory_xact_lock(240060);

-- Keep the existing space's ID so its counting history stays linked.
INSERT INTO rooms (
    code, name, room_type, building, capacity, capacity_confirmed,
    is_active, location, status, campus_id
)
SELECT 'DEMO-CS3-FREE-01', U&'Khu t\1EF1 h\1ECDc CS3', 'free_area',
       'K', 100, TRUE, TRUE, U&'L\1EA7u 1, T\00F2a K', 'active', campus_id
FROM campuses
WHERE code = 'CS3'
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    room_type = EXCLUDED.room_type,
    building = EXCLUDED.building,
    capacity = EXCLUDED.capacity,
    capacity_confirmed = TRUE,
    is_active = TRUE,
    location = EXCLUDED.location,
    status = EXCLUDED.status,
    campus_id = EXCLUDED.campus_id;

-- CS3 has one shared study space, not separate bookable topic rooms.
UPDATE rooms
SET is_active = FALSE
WHERE campus_id = (SELECT campus_id FROM campuses WHERE code = 'CS3')
  AND code <> 'DEMO-CS3-FREE-01';

INSERT INTO schema_migrations (version)
VALUES ('020_cs3_single_study_area')
ON CONFLICT (version) DO NOTHING;

COMMIT;
