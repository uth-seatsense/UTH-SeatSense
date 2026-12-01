# Báo cáo Tiến độ Dự án — UTH-SeatSense (Đề tài D6)

- **Ngày báo cáo:** 30/11/2026
- **Nhánh hiện tại:** `dev`
- **Commit mới nhất:** `dd9cbcc` (`Merge pull request #107 from uth-seatsense/feature/SEAT-85-chuan-hoa-response-occupancy`)
- **Trạng thái tổng thể:** **Đã thông toàn bộ API Must (`SEAT-84`, `SEAT-85`); sẵn sàng nối FE/Mobile (`SEAT-91`, `SEAT-92`) & kiểm thử hệ thống**

---

## 1. Tổng quan tiến độ theo từng phân hệ

| Phân hệ | Tiến độ ước tính | Đã làm được | Còn thiếu / Chưa hoàn tất |
|---|---|---|---|
| **Database (`database/`)** | **~95%** | Đầy đủ schema khởi tạo, migration & seed (`001`–`017`, `03`–`06`), PostgreSQL 16.6 chạy qua Docker Compose, có test persistence (`test_compose_persistence.py`). | Bổ sung bảng `calibration` & `device_status` khi làm `SEAT-88`, `SEAT-89`. |
| **Computer Vision (`cv/`)** | **~85%** | Đã có detector, tracker, line counter (`line_counter.py`), `video_service.py`, `webcam.py`, `event_client.py`, `event_queue.py`, API `routes.py` và 9 file test (`PHASE1`–`SPRINT4_RESULTS.md`). | Gửi heartbeat `PUT /cv/devices/{id}/status` (`SEAT-89`); chạy đánh giá ground-truth trên video thật cho `AT-01`, `AT-03`. |
| **Backend (`backend/`)** | **~82%** | Đã có **22 route OpenAPI** (20 route `/api/v1/*` + `/health`, `/health/db`). Đã hoàn thành Auth OTP, Rooms, CV ingest + `X-API-Key` + idempotency, Bookings + `availability` (`SEAT-84`, `#104`), **chuẩn hóa occupancy (`SEAT-85`, `#107`)**, Check-in QR (`SEAT-72`, `#101`), Check-in mã dự phòng thủ thư (`SEAT-71`, `#106`), `noshow_service.py`. | Các API mức **Should** cho thủ thư & CV heartbeat: `SEAT-86` (`dashboard.py` còn rỗng), `SEAT-87` (admin bookings), `SEAT-88` (đóng phiên & calibration), `SEAT-89` (device status), `SEAT-90` (admin rooms & audit). |
| **Frontend Web (`frontend/`)** | **~75%** | Đã có đầy đủ màn hình: `LoginPage.tsx`, `BookingPage.tsx`, `MyBookingsPage.tsx` (`SEAT-77`, `#105`), `RoomDetailPage.tsx`, `DashboardPage.jsx`, `CheckinPage.jsx`, `LibrarianCheckinPage.jsx`, `ProfilePage.jsx`, `HealthPage.jsx`. | Nối API thật cho `BookingPage`, occupancy schema mới và tắt mock mặc định (`SEAT-91` — **đã hết blocker từ Backend**); cài lại `jsdom` trong `node_modules` để chạy `npm test`. |
| **Android (`android/`)** | **~65%** | Đã có ứng dụng Kotlin/Compose (`MainActivity.kt`, `SeatSenseApi.kt`, `TokenStore.kt`, `SeatSenseApp.kt`) hỗ trợ đăng nhập, xem phòng, đặt phòng, QR. | Nối `availability` & occupancy schema mới (`SEAT-92` — **đã hết blocker từ Backend**), bổ sung unit test (`android/app/src/test/`), và test quét QR trên điện thoại thật (`SEAT-96`). |
| **Kiểm thử & Tài liệu (`tests/`, `docs/`)** | **~72%** | Đã có unit test từng module (`backend/tests/` 21 files gồm `test_occupancy_status.py` & `test_openapi_routes.py`, `cv/tests/` 9 files, `frontend/` 15 files); đã dựng khung `tests/api/`, `tests/integration/`, `tests/e2e/`, `tests/acceptance/` theo `SEAT-93`–`SEAT-98`; đã hợp nhất tài liệu SRS/Charter/mocks. | Chạy full Integration & E2E trên stack Docker Compose thật; hoàn tất báo cáo thực nghiệm `AT-01`–`AT-06` (`SEAT-97`) để chuyển Go/No-Go sang **GO**. |

---

## 2. Các hạng mục mới nhất đã merge (từ `#104` đến `#107`)

- **PR `#107` (`dd9cbcc` — `SEAT-85`):** Chuẩn hóa response occupancy (`data_status`: `fresh/stale/offline/insufficient`, `crowd_level`, `available_seats`, `over_capacity`, `recorded_at`), giữ trường cũ deprecated, bổ sung `backend/tests/test_occupancy_status.py` và cập nhật `docs/architecture/api-contracts.md`.
- **PR `#106` (`ec0ddbe` — `SEAT-71`):** API xác minh mã dự phòng cho thủ thư (`POST /api/v1/check-in/librarian`).
- **PR `#105` (`2db1805` — `SEAT-77`):** Hoàn thiện trang lịch đặt, hiển thị QR và hủy phòng (`MyBookingsPage.tsx`).
- **PR `#104` (`3fb27b6` — `SEAT-84`):** API khung giờ khả dụng (`GET /api/v1/rooms/{room_id}/availability`, `/api/v1/bookings/availability`).

---

## 3. Các điểm nghẽn / Mâu thuẫn cần lưu ý sau `#107`

1. **Cặp ngưỡng trùng lặp trong `backend/app/core/config.py`:**
   - Sau `#107`, `config.py` đang có cặp mới `occupancy_sparse_threshold` / `occupancy_crowded_threshold` (0.50 / 0.80) **song song với** cặp cũ `occupancy_low_threshold` / `occupancy_high_threshold` (0.30 / 0.70). Cần xóa cặp cũ khi không còn code nào dùng.
2. **Mâu thuẫn `CHECKIN_GRACE_MINUTES` (`10 phút` vs `15 phút`):**
   - `docker-compose.yml` & SRS (`TC-08`, `TC-09`) là **15 phút**, nhưng `.env.example` & `config.py` vẫn để mặc định **10 phút**.
3. **Môi trường test Frontend:** `npm test` báo thiếu package `jsdom` trong `frontend/node_modules` (cần chạy `npm install`).
4. **Điều kiện Go/No-Go (`SEAT-59` / `SEAT-97`):** Cần video thử có ground truth để chốt `AT-01` (sai số ≤ 10%) và `AT-03` (≥ 5 FPS).

---

## 4. Kế hoạch hành động tiếp theo (Ưu tiên)

1. **Ưu tiên 1 (Must — làm ngay):** Nối API thật cho Web (`SEAT-91`) và Android (`SEAT-92`) vì `SEAT-84` và `SEAT-85` đã lên `dev`.
2. **Ưu tiên 2 (Should):** Hoàn thiện cụm API thủ thư & CV heartbeat (`SEAT-86`, `SEAT-87`, `SEAT-88`, `SEAT-89`, `SEAT-90`).
3. **Ưu tiên 3 (Kiểm thử & Nghiệm thu):** Bật Docker Compose, chạy `tests/api/`, `tests/integration/`, `tests/e2e/`, test QR trên Android thật (`SEAT-96`) và đo `AT-01`–`AT-06` (`SEAT-97`).
