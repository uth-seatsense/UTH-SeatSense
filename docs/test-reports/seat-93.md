# SEAT-93 — Kiểm thử tích hợp liên module

**Ngày chạy:** 2026-12-25  
**Phạm vi:** Docker cục bộ + PostgreSQL thật; không push, không cập nhật Jira.

## [SEAT-116](https://nhauyen70205.atlassian.net/browse/SEAT-116) — đối chiếu TC-20 sau khi merge

Commit `4fe5325` mang mã cũ SEAT-113, đã vào `dev` qua
[PR #197](https://github.com/uth-seatsense/UTH-SeatSense/pull/197) (`3cbaaf1`).
Tại `e589e25`, `backend/`, `tests/integration/` và log bên dưới không khác
`4fe5325`. Đây là kết quả đối chiếu Git, không phải lần chạy test mới.

### SEAT-113 — kiểm tra lại TC-20 ngày 25/12/2026

**PASS – 3/3** trên Docker/PostgreSQL. [Log kiểm tra lại](seat113-pytest-output.txt).
Phòng `topic_room` không có booking trả 0 đúng quy tắc. Khi chỉ đổi sang
`free_area`, backend local dùng nguồn video nên trả `insufficient`.
Chạy backend riêng với `APP_ENV=test` (nguồn webcam) và `free_area`:
13 lượt vào cho 12 chỗ trả `fresh`, 13 người, 0 chỗ trống, `over_capacity=true`.
Gửi lại sự kiện cuối không tăng số đếm. Không sửa logic backend.
TC-03, TC-07 và phần persistence TC-12 chưa chạy lại.

## Môi trường ban đầu

- PostgreSQL 16.6 Docker (`uth-seatsense-db-1`): healthy.
- Backend FastAPI chạy container cục bộ `seat93-backend`, kết nối Docker network `uth-seatsense_seatsense_network`.
- Test tạo room `SEAT93-<uuid>` ở CS1 và chỉ xóa dữ liệu thuộc namespace đó khi teardown.
- Không dùng dữ liệu/QR/tài khoản người dùng thật.

## Test case và kết quả

| ID | Kịch bản | Bước chính | Kỳ vọng | Kết quả | Trạng thái |
|---|---|---|---|---|---|
| TC-04 | CV event idempotency | POST `/api/v1/cv/events` hai lần cùng `event_id`, kèm `X-API-Key` | Cả hai 201; lần 1 `duplicate=false`, lần 2 `true` | Đúng như kỳ vọng | PASS |
| TC-22 / SEAT-89 | CV API key guardrail | POST không key và key sai | 401 | Cả hai trả 401 | PASS |
| TC-20 | Fresh + over-capacity | Seed counting session 0; gửi 13 event `in` cho room capacity 12; GET latest | `fresh`, count 13, `over_capacity=true` | `fresh` nhưng count vẫn **0** | FAIL — defect |
| TC-03 | Fresh → stale → offline | Cần điều khiển clock/timeout 30s/90s trong stack thực | Các trạng thái tuần tự | Chưa chạy do defect TC-20 làm count event không cập nhật aggregate | BLOCKED |
| TC-07 | 5 booking đồng thời | 5 JWT sinh viên khác nhau, POST cùng room/time | 1×201, 4×409 | Compose không có Mailpit/fixture tạo 5 OTP sinh viên; không giả mạo pass | BLOCKED |
| TC-12 | Docker health + persistence | `docker compose ps`, `/health/db`, restart DB, kiểm tra dữ liệu | Service healthy, dữ liệu tồn tại | DB health PASS; kiểm thử persistence đầy đủ chưa chạy vì build CV kéo Torch/CUDA bị dừng để không tải nhiều GB không cần thiết | PARTIAL |

## Hiện tượng ban đầu (đã giải thích ở SEAT-113)

Sau 13 request `POST /cv/events` hợp lệ (mỗi request trả 201), endpoint
`GET /api/v1/occupancy/rooms/{id}/latest` trả `data_status="fresh"` nhưng
`estimated_occupancy=0`. Đây là sai khác với hợp đồng kiểm thử đếm người và
chặn kết luận TC-03/TC-22.

## Tệp minh chứng

- `tests/integration/conftest.py`: fixture PostgreSQL thật, seed/cleanup theo UUID.
- `tests/integration/test_cv_to_db_flow.py`: TC-04, API key, fresh/over-capacity.
- `tests/integration/test_booking_concurrency_pg.py`: đặc tả TC-07, đánh dấu skip có lý do.
- `tests/integration/test_docker_health.py`: kiểm tra health stack.
- [seat93-pytest-output.txt](seat93-pytest-output.txt): output test thô.
- [seat93-docker-ps.txt](seat93-docker-ps.txt): trạng thái Docker.
- `seat-93/01-api-health.png`: ảnh endpoint `/health/db` xác nhận Backend ↔ PostgreSQL hoạt động.
- `seat-93/02-seat93-requirements.png`: ảnh Jira SEAT-93 được dùng để đối chiếu phạm vi test (chỉ lưu local, không sửa Jira).

## Lệnh kiểm tra lại

Chép test mới và chạy API riêng trong terminal thứ nhất (không đổi API chính):

```powershell
docker cp tests/integration/. seat93-backend:/tmp/seat113
docker exec -e APP_ENV=test seat93-backend python -m uvicorn main:app --port 8113 --lifespan off
```

Trong terminal thứ hai, thay các giá trị mẫu bằng thông tin môi trường test:

```powershell
docker exec -e SEAT93_DATABASE_URL=postgresql://seatsense:<password>@db:5432/seatsense `
  -e SEAT93_CV_API_KEY=<key> -e SEAT93_BASE_URL=http://localhost:8113/api/v1 `
  seat93-backend python -m pytest /tmp/seat113/test_cv_to_db_flow.py -v
```

Không đưa secret thực tế vào report hay commit.
