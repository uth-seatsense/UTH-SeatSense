# Sprint 6 — Nghiệm thu thực nghiệm & Go/No-Go (SEAT-97)

**Ngày lập:** 2026-12-25 15:08 ICT  
**Phạm vi:** đối chiếu SRS Mục 8, TC-01–TC-24 và AT-01–AT-06.  
**Quyết định hiện tại: NO-GO / CONDITIONAL** — chưa đủ bằng chứng để đóng các blocker thực nghiệm Must.

## Kết luận điều hành

Không thể chuyển dự án sang GO trong lần đánh giá này. `cv/videos/` ban đầu chỉ có `.gitkeep`; thư mục Drive được trích trong hồ sơ Sprint 4 hiện cho tải `test.mp4` (27.7 MB). Không có ground-truth file riêng; phép so sánh dùng baseline đếm tay IN=5/OUT=3 đã ghi trong báo cáo SEAT-52. Do chỉ có một clip và một baseline, chưa đáp ứng 5–10 phiên.

Phiên stability AT-05 đang được theo dõi từ 2026-12-25 14:51 ICT trong ít nhất 4 giờ. CSV được ghi dần tại [sprint6-stability.csv](sprint6-stability.csv); kết quả cuối cùng sẽ được ghi sau khi phiên kết thúc. Mẫu đầu tiên: frontend/backend/CV HTTP 200, DB/backend/CV healthy, 0 restart, 0 log match lỗi trong cửa sổ 60 giây.

### Chỉ tiêu nghiệm thu

| Chỉ tiêu | Kết quả hiện có | Trạng thái Sprint 6 |
|---|---|---|
| AT-01 — sai số tổng hợp ≤10%, 5–10 phiên | Tái chạy clip `test.mp4`: ground truth lịch sử IN=5/OUT=3, CV IN=2/OUT=1; sai số gộp `(3+2)/(5+3)=62.5%`. Chỉ một video/phiên; không đạt ngưỡng và số phiên. Xem `sprint6-cv-accuracy.csv`. | **Fail — 62.5%, một phiên** |
| AT-02 — p95 CV→Backend/PostgreSQL→Web ≤5 s, ≥20 event_id | Có 20 mẫu lịch sử CV→HTTP/API-DB, p95 21.33 ms; không ghi timestamp lúc persist và lúc Web hiển thị. Không đủ ba chặng để chứng minh AT-02. Xem `sprint6-e2e-latency.csv`. | **Blocked** |
| AT-03 — median FPS ≥5 tại 416 px | Chạy CPU toàn pipeline trên 3 lượt ghép của clip, 4,356 frame. Sau warm-up 60 s, lấy 60 bucket một giây từ timestamp hoàn tất frame: median **18 FPS**, min 7, max 26. | **Pass — phép đo FPS** |
| AT-04 — SUS ≥70 | Không tìm thấy dữ liệu khảo sát người tham gia trong workspace. | **Blocked** |
| AT-05 — chạy liên tục ≥4 giờ | Đang chạy local Docker Compose; cần chờ đủ thời lượng để tổng kết. | **Running** |
| AT-06 — no-show tại CS1/CS3 hoặc kịch bản TC-09 | Kịch bản E2E disposable PostgreSQL: job no-show qua ngưỡng 15 phút, đổi trạng thái và trả khung giờ trên availability. Chưa đo tỷ lệ thực địa. | **Pass — kịch bản; giới hạn thực địa** |

## Bảng tổng hợp TC-01–TC-24

“Pass” dưới đây chỉ áp dụng cho phạm vi/evidence được ghi; không khẳng định đã chạy mọi biến thể của SRS.

| TC | Trạng thái | Bằng chứng / phần còn thiếu |
|---|---|---|
| TC-01 | Partial | Có kiểm tra phòng/cơ sở trong API và Dashboard; chưa có đối chiếu nghiệm thu đầy đủ toàn catalog trên UI trong phiên này. |
| TC-02 | Partial | Có kiểm thử occupancy/data-status trong báo cáo cũ; chưa chạy lại toàn bộ trạng thái N0/capacity trên UI ở Sprint 6. |
| TC-03 | Partial | Sprint 5 ghi nhận fresh→stale→offline ở trang phòng; tổng quan từng có giới hạn khi aggregate insufficient. |
| TC-04 | Partial | Hồ sơ lịch sử cho thấy đếm IN/OUT đúng trên một clip; Sprint 6 thiếu video/ground truth để tái kiểm tra 5–10 phiên. |
| TC-05 | Pass (phần đã chạy) | Sprint 5: OTP, booking hợp lệ và từ chối input không hợp lệ; web ở viewport 360/1440 px. |
| TC-06 | Pass | Sprint 5: đặt chồng lấn trả 409. |
| TC-07 | Pass | Sprint 5: request đồng thời cho cùng phòng/giờ chỉ một booking được lưu. |
| TC-08 | Partial | QR hợp lệ và camera Android check-in thành công; các ca lỗi QR trên APK chưa chạy hết. |
| TC-09 | Pass — kịch bản | Sprint 6 E2E: no-show job, status và availability; Sprint 5 có kiểm thử biên 15 phút và lượt đã check-in. |
| TC-10 | Partial | Sprint 6 E2E: Dashboard CS1/CS3 khớp DB, student API trả 403, audit log nhìn thấy; thay đổi cấu hình phòng có đủ actor/time/content chưa được nghiệm thu toàn phần. |
| TC-11 | Partial | Có responsive web 360/1440 cho một số luồng; chưa có ma trận hoàn chỉnh desktop/tablet/mobile. |
| TC-12 | Pass — local | Compose health và persistence được ghi nhận trong Sprint 5; frontend rebuild local trả HTTP 200. Chưa kiểm tra máy mới. |
| TC-13 | Partial | Chỉ có kết quả lịch sử một clip; chưa đủ 5–10 phiên và ground truth hiện hành. |
| TC-14 | Blocked | Không có bộ SUS 15–30 người dùng và bảng tính điểm. |
| TC-15 | Pass — SMTP sink | OTP, giới hạn và login được kiểm trong môi trường SMTP nội bộ; email đến hộp thư trường ngoài chưa xác minh. |
| TC-16 | Pass (phần đã chạy) | API chặn đặt `free_area`; catalog booking chỉ có `topic_room`. |
| TC-17 | Partial | APK đã chạy một số luồng trên BlueStacks Android 9; chưa đủ negative cases/ma trận thiết bị. |
| TC-18 | Partial | API và Dashboard lọc CS1/CS3 đúng; chưa nghiệm thu mọi ID/phân tách xuyên suốt toàn bộ UI và booking. |
| TC-19 | Pass — E2E | Calibration có lý do/audit; role sinh viên bị 403; raw `CountEvent` không đổi. |
| TC-20 | Partial | Có test insufficient-data ở unit/UI trước đó; chưa chạy lại đầy đủ toàn ma trận UI Sprint 6. |
| TC-21 | Blocked | Chưa có phê duyệt retention và bằng chứng chu kỳ xóa/ẩn danh theo SRS. Không có video thử trong workspace để xóa sau đo. |
| TC-22 | Pass — hợp đồng | Sprint 5: duplicate idempotency, conflict, timezone và validation. |
| TC-23 | Pass — E2E | Event cũ trước session bị từ chối; event online đầu tạo session N0=0; retry không nhân đôi và delta tính đúng một lần. |
| TC-24 | Blocked | Không có biên bản phê duyệt hoặc bằng chứng truy cập thử ngoài nhóm/cùng Wi-Fi; không mở hosting/tunnel. |

## Bằng chứng và phương pháp

- SRS Mục 8.1 là nguồn ngưỡng. Sai số tổng hợp dùng tổng sai số tuyệt đối chia tổng đếm tay, không lấy trung bình phần trăm phiên.
- [Sprint 4 Go/No-Go](sprint4-go-no-go.md), [Sprint 5 test report](sprint5-test-report.md), [SEAT-52 CV results](../../cv/tests/SPRINT4_RESULTS.md) là hồ sơ lịch sử; không thay cho phép đo mới.
- [CSV latency Sprint 6](sprint6-e2e-latency.csv) chứa 20 event_id lịch sử, nhưng timestamp Web/persist không có; những trường trống không được suy diễn.
- [CSV CV Sprint 6](sprint6-cv-accuracy.csv) ghi phép đo mới, baseline lịch sử và giới hạn một phiên. [FPS từng giây](sprint6-fps-1s.csv) có đúng 60 bucket sau warm-up.
- [Đồ thị AT-01/AT-03](sprint6-metrics.png) hiển thị chênh lệch manual/CV và 60 điểm FPS cùng ngưỡng SRS.
- [CSV stability](sprint6-stability.csv) được ghi mỗi phút từ local Docker Compose. Đây là kiểm tra môi trường nhóm, không phải SLA hoặc độ ổn định production.
- Ảnh Dashboard Web CS1/CS3 được nhắc trong bản báo cáo trước không có trong workspace hoặc Downloads tại thời điểm gom hồ sơ, nên chưa được đính kèm vào `feat-95`.

## Điều kiện để đổi sang GO

1. Cung cấp thêm video và ground truth đã được phép dùng để đủ 5–10 phiên (hoặc ghi xác nhận baseline độc lập cho các phiên).
2. Thu ≥20 event_id mới có timestamp CV, persistence Backend/PostgreSQL và Web hiển thị để tính AT-02; giữ mẫu lỗi/mất không ghép được.
3. Chờ phiên AT-05 đạt 4 giờ rồi ghi kết quả cuối từ CSV stability.
4. Đóng các Must đang Partial/Blocked, gồm TC-04/TC-13 và phần nghiệm thu còn thiếu của TC-10; ghi evidence cho TC-21/24 theo phê duyệt tương ứng.
5. Chỉ đổi trạng thái Jira sau khi chủ sở hữu dữ liệu/nhóm phê duyệt bằng chứng. Báo cáo này không tự cập nhật Jira.

**Kết luận:** SEAT-97 hiện **NO-GO**. AT-01 đo được nhưng sai số 62.5% và chỉ có một phiên; AT-02 thiếu timestamp Web/persist; AT-04 không có SUS; AT-05 đang chạy; TC-13 chưa đủ 5–10 phiên. Hệ thống tự động chặn lệnh xóa bản video tạm sau đo; bản tải về còn tại `.playwright-cli/test.mp4` và `cv/videos/sprint6-test.mp4`, cùng bản lặp tạm trong container CV (`/tmp/sprint6-test.mp4`, `/tmp/sprint6-loop-3x.mp4`). Kết quả tạm per-frame còn tại các thư mục `/tmp/sprint6-output*` trong container, gồm `results.jsonl` có bbox/track metadata. File nguồn Drive dùng chung không có quyền xóa trong phiên hiện tại. Cần xóa thủ công các bản tạm sau khi phiên stability hoàn tất.

