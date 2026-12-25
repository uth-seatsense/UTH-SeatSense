# SEAT-93 — Kiểm thử tích hợp liên module

**Ngày chạy:** 2026-12-25  
**Phạm vi:** Docker cục bộ + PostgreSQL thật; không push, không cập nhật Jira.

## Môi trường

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

## Defect cần xử lý trước khi nghiệm thu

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

## Lệnh tái hiện

```powershell
docker exec -e SEAT93_DATABASE_URL=postgresql://seatsense:<password>@db:5432/seatsense `
  -e SEAT93_CV_API_KEY=<key> -e SEAT93_BASE_URL=http://localhost:8000/api/v1 `
  seat93-backend python -m pytest /app/tests/integration/test_cv_to_db_flow.py -v
```

Không đưa secret thực tế vào report hay commit.
