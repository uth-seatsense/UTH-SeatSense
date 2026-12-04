# SEAT-82 verification - 2026-12-04

## Scope

- Manual check-in page: `frontend/src/pages/LibrarianCheckinPage.tsx`.
- Page tests: `frontend/tests/LibrarianCheckinPage.test.tsx`.
- Route: `/librarian/checkin`.
- API: `POST /api/v1/check-in/librarian`.
- Allowed roles: `admin` and `librarian`, per the product-owner clarification
  that the librarian uses an admin account. Students and anonymous users cannot
  verify check-ins. Backend role checks remain mandatory.
- Payload: `{ "booking_id": 42, "manual_code": "<actual check-in token>" }`.
- Students copy the real token from My Bookings; `UTH-PASS-42` is only a display
  ticket reference, not proof of authorization.
- Existing backend rules still validate the booking, check-in window, token
  signature, token expiry and one-time use, and record the verifier.

Reviewed requirements: FR-CHK-02, FR-CHK-03, BR-10 and Q-07 in
`docs/requirements/srs.md`.

## Operator flow

1. Student opens My Bookings and selects the correct booking.
2. Student selects "Sao chep ma check-in" or manually copies the read-only token.
3. Staff opens Check-in thu cong, enters the booking ID and pastes the token.
4. Staff submits and checks the success message before admitting the student.
5. Invalid codes and expired windows show an error without falsely expiring
   the staff login. A genuinely invalid login still requires signing in.

Use the latest code: opening/reloading a ticket can issue a replacement token
and revoke its predecessor. Never submit a screenshot image or UTH-PASS number
as the token. Mock/demo tickets do not work against the live API.

## Automated checks

Executed locally on December 4, 2026:

| Check | Result | Evidence |
| --- | --- | --- |
| Frontend suite, `npm test -- --maxWorkers=2` | 32 files, 230 tests passed | `frontend-tests.txt` |
| Check-in API suites | 17 tests passed | `backend-tests.txt` |
| Backend authorization suite | 53 tests passed | Terminal output |
| Production build, `npm run build` | Passed | `build.txt` |
| TypeScript, `tsc --noEmit --pretty false` | Passed | No diagnostics |
| `git diff --check` | Passed | No diagnostics |

The page tests cover successful manual input for both staff roles, unauthorized
users, incorrect/expired/used codes, unopened/closed windows, missing bookings,
network errors, UTH-PASS confusion, JSON QR input, mismatched booking IDs and
repeat-submit blocking. Student-page tests cover token copying and clipboard
failure. Backend tests verify role enforcement and persisted verifier identity.

Backend warning: the existing Starlette/httpx TestClient integration emits a
deprecation warning; these checks do not change that dependency.

## Screenshot evidence

These are real browser renderings with deliberately mocked API responses, not
proof of a live deployment or a production check-in. No real student data,
credentials or usable check-in tokens appear in the images.

- `admin-success.png`: admin can submit manual check-in and see success.
- `invalid-code.png`: incorrect code shows its error and keeps staff signed in.
- `invalid-code-mobile.png`: the same failure on a 390px mobile viewport.
- `student-blocked.png`: a student is redirected away from the staff route.
- `student-copy-code-mobile.png`: student ticket exposes its actual token for copying.

Capture script: `scripts/capture-seat82.mjs`, using Node's built-in WebSocket.
Start Vite on `127.0.0.1:4178` and an isolated headless Chromium with remote
debugging on `127.0.0.1:9228`, then run:

```powershell
node scripts/capture-seat82.mjs
```

Use a temporary browser profile under `.local/`, never a personal browser profile.
The script intercepts the local application's API requests before they reach the
backend. Browser automation reported no uncaught runtime exceptions.

## PR / Jira handoff

Attach the PNG files and test reports in this directory to the PR and SEAT-82.
This workspace task does not upload attachments, create a PR or change Jira status.
An end-to-end acceptance check on the deployed environment remains necessary
after deploying both the frontend and backend role change.
