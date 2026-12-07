BEGIN;

SELECT pg_advisory_xact_lock(240059);

-- Preserve the existing study area's ID and its observation history.
UPDATE rooms
SET code = 'B301A-L1'
WHERE code = 'DEMO-CS1-FREE-01'
  AND NOT EXISTS (SELECT 1 FROM rooms WHERE code = 'B301A-L1');

INSERT INTO rooms (
    code, name, room_type, building, capacity, capacity_confirmed,
    is_active, location, status, campus_id
)
SELECT seed.code, seed.name, 'free_area', 'B301A', 60, TRUE,
       TRUE, seed.location, 'active', campus.campus_id
FROM (
    VALUES
        ('B301A-L1', U&'Khu t\1EF1 h\1ECDc t\1EA7ng d\01B0\1EDBi', U&'T\1EA7ng d\01B0\1EDBi, B301A'),
        ('B301A-L2', U&'Khu t\1EF1 h\1ECDc t\1EA7ng tr\00EAn', U&'T\1EA7ng tr\00EAn, B301A')
) AS seed(code, name, location)
JOIN campuses AS campus ON campus.code = 'CS1'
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

-- Do not count an obsolete combined area a second time.
UPDATE rooms
SET is_active = FALSE
WHERE code = 'DEMO-CS1-FREE-01'
  AND campus_id = (SELECT campus_id FROM campuses WHERE code = 'CS1');

INSERT INTO schema_migrations (version)
VALUES ('019_cs1_study_area_capacities')
ON CONFLICT (version) DO NOTHING;

COMMIT;
