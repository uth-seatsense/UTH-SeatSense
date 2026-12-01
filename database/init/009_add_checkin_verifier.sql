BEGIN;
ALTER TABLE check_ins
    ADD COLUMN IF NOT EXISTS verified_by_user_id INTEGER
        REFERENCES users(user_id) ON DELETE SET NULL;
COMMENT ON COLUMN check_ins.verified_by_user_id IS
    'Authenticated librarian who verified a manual check-in; NULL for QR and legacy records.';
COMMIT;
