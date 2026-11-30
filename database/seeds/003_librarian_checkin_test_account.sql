-- Local/e2e test account for the librarian manual check-in workflow.
-- The account uses the normal OTP flow; no password or bypass token is created.
BEGIN;
INSERT INTO users (display_name, email, password_hash, role, is_active)
VALUES ('Librarian Test', 'librarian-test@ut.edu.vn', NULL, 'librarian', TRUE)
ON CONFLICT (email) DO UPDATE
SET display_name = EXCLUDED.display_name,
    role = 'librarian',
    is_active = TRUE;
COMMIT;

