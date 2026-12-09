-- Store the normalized occupancy/capacity ratio and index time based retention.
BEGIN;
SELECT pg_advisory_xact_lock(240026);

ALTER TABLE occupancy_records
    ADD COLUMN IF NOT EXISTS density_ratio DOUBLE PRECISION;

ALTER TABLE occupancy_records
    DROP CONSTRAINT IF EXISTS ck_occupancy_density_ratio;
ALTER TABLE occupancy_records
    ADD CONSTRAINT ck_occupancy_density_ratio
    CHECK (density_ratio IS NULL OR density_ratio >= 0 AND density_ratio < 'Infinity'::double precision);

CREATE INDEX IF NOT EXISTS idx_occupancy_recorded_at
    ON occupancy_records (recorded_at);
CREATE INDEX IF NOT EXISTS idx_count_events_event_time
    ON count_events (event_time);

INSERT INTO schema_migrations (version)
VALUES ('026_occupancy_density_retention') ON CONFLICT (version) DO NOTHING;
COMMIT;
