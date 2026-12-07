BEGIN;

UPDATE users
SET role = 'librarian'
WHERE role = 'admin';

DO $$
DECLARE
    role_check RECORD;
BEGIN
    FOR role_check IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'users'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%role%'
    LOOP
        EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', role_check.conname);
    END LOOP;
END $$;

ALTER TABLE users
    ADD CONSTRAINT ck_users_role CHECK (role IN ('student', 'librarian'));

COMMENT ON COLUMN users.role IS 'Access control: student (basic), librarian (staff).';

INSERT INTO schema_migrations (version)
VALUES ('025_unify_staff_role')
ON CONFLICT (version) DO NOTHING;

COMMIT;
