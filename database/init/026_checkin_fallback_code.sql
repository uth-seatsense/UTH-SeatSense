-- Add short-lived, booking-bound manual check-in codes without changing QR tokens.
BEGIN;
SELECT pg_advisory_xact_lock(240026);

ALTER TABLE checkin_tokens
    ADD COLUMN IF NOT EXISTS fallback_code_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS fallback_code_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS fallback_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS fallback_locked_until TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'checkin_tokens'::regclass
          AND conname = 'ck_checkin_tokens_fallback_attempts'
    ) THEN
        ALTER TABLE checkin_tokens
            ADD CONSTRAINT ck_checkin_tokens_fallback_attempts
            CHECK (fallback_attempts BETWEEN 0 AND 4);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'checkin_tokens'::regclass
          AND conname = 'ck_checkin_tokens_fallback_expiry'
    ) THEN
        ALTER TABLE checkin_tokens
            ADD CONSTRAINT ck_checkin_tokens_fallback_expiry
            CHECK (
                (fallback_code_hash IS NULL AND fallback_code_expires_at IS NULL)
                OR (
                    fallback_code_hash IS NOT NULL
                    AND fallback_code_expires_at IS NOT NULL
                    AND fallback_code_expires_at <= expires_at
                )
            );
    END IF;
END $$;

INSERT INTO schema_migrations (version)
VALUES ('026_checkin_fallback_code')
ON CONFLICT (version) DO NOTHING;

COMMIT;
