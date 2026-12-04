# SEAT-91 API verification - 2026-12-04

## Scope and result

This check covers disabling runtime mock data and running the existing web and
backend test suites. It does not establish that every SEAT-91 acceptance criterion
is complete. The backend suite now passes all enabled tests.

Mock mode was already disabled in the local env files, env examples, Dockerfile
defaults and Compose defaults. The running frontend container was checked:

```text
VITE_USE_MOCK=false
VITE_API_BASE_URL=/api/v1
VITE_BACKEND_PROXY_TARGET=http://backend:8000
```

Regression tests now verify that absent/false/invalid mock settings use HTTP and
that a real occupancy API failure does not silently return fixtures. Explicit
`VITE_USE_MOCK=true` remains available for automated mock tests.

## Runtime repair

The running Docker backend initially used an older image without
`/api/v1/dashboard/summary`. Backend and frontend were rebuilt from the current
workspace.

The new backend exposed a missing database migration: `counting_sessions` lacked
`calibrated_count` and `calibrated_at`, and `calibrations` did not exist. Occupancy
requests returned 503. The upgrade audit script now checks the requirements of
`019_calibration.sql`.

The local database was backed up before applying that additive migration:

```text
.local/db-backups/before-web-20261204T042457031091Z.dump
```

After migration the occupancy smoke checks returned 200 again. No bookings,
accounts or rooms were deleted by this verification task.

For teammates with an existing Docker database:

```powershell
backend\.venv\Scripts\python.exe scripts/upgrade-web-db.py
backend\.venv\Scripts\python.exe scripts/upgrade-web-db.py --apply
```

The apply command backs up the database before applying missing migrations.
It requires the local Python environment, psycopg, Docker access and `.env`.
Do not commit `.env` or database backup files.

## Checks run

| Check | Result |
| --- | --- |
| Frontend, `npm test -- --maxWorkers=2` | 32 files, 240 tests passed |
| Frontend production build | Passed |
| TypeScript, `tsc --noEmit --pretty false` | Passed |
| Backend full suite | 373 passed, 40 skipped; 8 subtests passed |
| Backend with disposable PostgreSQL integration enabled | 502 passed, 4 intentional skips; 8 subtests passed |
| Real HTTP smoke checks after migration | 40/40 passed: 20 through port 3000, the same 20 directly through port 8000 |

The HTTP checks use actual Docker services, not intercepted or mock responses.
Public health, room listing/detail, busy availability and CS1/CS3 occupancy were
checked. Protected routes were checked without credentials for expected 401
responses. Invalid inputs and absent rooms were checked for 422/404.

These negative authorization checks do not prove successful authenticated access
or write flows. No OTP messages, real bookings, cancellations or CV events were
submitted against the live database by the smoke script.

Raw local reports:

- `.local/verification/seat91/frontend-tests.txt`
- `.local/verification/seat91/backend-tests.txt`
- `.local/verification/seat91/backend-tests.xml`
- `.local/verification/seat91/http-smoke.txt`

## Backend test repairs

The initial full run had 27 failures. After repairs the full run reports
373 passed, 40 skipped and 8 subtests passed, with no failures.

- Room and occupancy database overrides now belong to individual fixtures,
  rather than being installed during module import. Shared mobile and CV fixtures
  restore their own overrides without clearing unrelated dependencies.
- Public room listing is tested as HTTP 200, matching the existing endpoint.
- CV and event fixtures create the complete in-memory schema and explicit
  confirmed capacity and counting-session baseline. Event retry assertions verify
  the current session count and one persisted raw event, not obsolete snapshots.
- Missing counting-session data is tested as HTTP 200 with `insufficient` and
  null counts. Aggregate tests reject partial totals when any room is unknown.
- Freshness regression coverage checks observation time, not delivery time:
  receiving an old webcam observation now must not make it fresh.
- The mobile QR fixture provides a test-only signing secret. Production signing
  requirements and authentication behavior are unchanged.
- All repairs use isolated SQLite databases. No live bookings were changed.

The default run skips 40 opt-in integration/PostgreSQL cases. The follow-up below
enables their PostgreSQL coverage without using the working application database.
A Starlette/httpx deprecation warning remains. Passing these tests does not prove
every authenticated live flow or complete SEAT-91 acceptance criteria.

## Disposable PostgreSQL follow-up

`scripts/run-postgres-tests.py` creates a uniquely named PostgreSQL 16.6 container
on a random loopback port, with a random password and no application volumes or
credentials. It initializes the booking database using every init SQL file,
creates separate `seat84_verify` and `seat90_verify` databases, seeds two booking
test accounts and a topic room, and enables all four PostgreSQL test modules.
The container and its anonymous volume are removed in `finally`.

The cold initialization exposed a real migration ordering bug:
`019_calibration.sql` ran before `06_counting_session.sql`. The new idempotent
`018_counting_session.sql` bootstraps the required table before calibration,
while the legacy upgrade filename remains available. No application database
migration was applied during this follow-up.

The CV persistence fixture now applies the current full migration set, including
UTF-8 BOM handling, instead of just the original two migrations. Its assertions
match the current service: unknown room codes are rejected, a registered room is
mapped, and identical retries do not insert duplicate rows. The CLI test seeds
the example room before saving.

Run from the repository root, with Docker available:

```powershell
backend\.venv\Scripts\python.exe scripts/run-postgres-tests.py
```

Logs are saved to:

- `.local/verification/seat91/backend-postgres-tests.txt`
- `.local/verification/seat91/backend-postgres-tests.xml`

Final full run: **502 passed, 4 skipped, 8 subtests passed**, zero failures,
in 163.51 seconds. The container was removed after completion. The four skips
are not missing configuration: two concurrency tests skip their SQLite variants
while their PostgreSQL variants pass, and two synthetic availability-limit cases
deliberately insert overlapping active bookings that PostgreSQL's GiST exclusion
constraint rejects. Those synthetic cases still pass on SQLite.
The 40 read-only live HTTP smoke checks also passed again after this follow-up.

## Reproduce

```powershell
docker compose up -d --build backend frontend
python scripts/check-web-api.py --backend-url http://localhost:8000
cd frontend
npm test -- --maxWorkers=2
npm run build
.\node_modules\.bin\tsc.cmd --noEmit --pretty false
cd ..\backend
.\.venv\Scripts\python.exe -m pytest tests -q -p no:cacheprovider
```

## Current implementation and acceptance scope

The user clarified that the student overview and staff administration are
different experiences. `/dashboard` remains available as the overview; it must
not be blocked for students merely because the Jira description uses the name
DashboardPage for staff statistics. The existing implementation gates operational
metrics and `/dashboard/summary` requests on admin/librarian roles. Regression
tests now cover both staff roles and verify students retain personal upcoming
bookings without rendering or requesting operational metrics.

Page filenames are not acceptance failures by themselves. Existing booking,
room-detail and staff routes should be evaluated by behavior rather than requiring
an additional RoomsPage solely to match the original file list.

- Bulk room-status integration must replace per-room occupancy requests in the
  room service. `getCampusRooms` still requests room occupancy individually.
- The requested booking/conflict video, four data-state screenshots and
  360px/1440px acceptance evidence were not produced in this verification task.
- Successful authenticated flows and comparison of all displayed values with
  direct API responses remain necessary before marking SEAT-91 Done.
