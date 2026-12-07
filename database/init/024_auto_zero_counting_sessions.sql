BEGIN;

ALTER TABLE counting_sessions
    ALTER COLUMN started_by DROP NOT NULL;

INSERT INTO schema_migrations (version)
VALUES ('024_auto_zero_counting_sessions')
ON CONFLICT (version) DO NOTHING;

COMMIT;
