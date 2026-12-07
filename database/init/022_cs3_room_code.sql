BEGIN;

SELECT pg_advisory_xact_lock(240060);

-- Rename in place to preserve the space's ID and associated history.
UPDATE rooms
SET code = 'CS3-TK1'
WHERE code = 'DEMO-CS3-FREE-01'
  AND campus_id = (SELECT campus_id FROM campuses WHERE code = 'CS3');

INSERT INTO schema_migrations (version)
VALUES ('022_cs3_room_code')
ON CONFLICT (version) DO NOTHING;

COMMIT;
