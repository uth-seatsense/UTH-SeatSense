# Kết nối web với API thật

Frontend mặc định gọi `/api/v1` qua Vite proxy đến backend; `VITE_USE_MOCK=false`.
Không tự chuyển sang dữ liệu mẫu khi API lỗi. Trang đăng nhập giữ nguyên giao diện.

## Các luồng đã kết nối

| Luồng | API |
| --- | --- |
| Yêu cầu OTP, đăng nhập, khôi phục phiên, đăng xuất | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` |
| Xem và sửa tên/MSSV | `GET /auth/me`, `PATCH /auth/me` |
| Lưu tùy chọn thông báo trong ứng dụng | `GET/PATCH /auth/me/preferences` |
| Tổng quan và sức chứa từng phòng | `GET /occupancy/current`, `GET /occupancy/rooms/status` |
| Lịch sắp tới, thống kê, thông báo cá nhân | `GET /dashboard/me` |
| Danh sách/chi tiết phòng | `GET /rooms`, `GET /rooms/{id}` |
| Giờ trống và đặt phòng | `GET /bookings/availability`, `POST /bookings` |
| Lịch sử đầy đủ, hủy phòng | `GET /bookings` (đọc đủ các trang), `DELETE /bookings/{id}` |
| Vé QR một lần và hạn dùng do máy chủ cấp | `POST /bookings/{id}/check-in-token` |
| Check-in sinh viên/thủ thư | `POST /check-in`, `POST /check-in/librarian` |
| Thủ thư khởi tạo số đếm thực tế | `POST /occupancy/rooms/{id}/counting-sessions` |

Các đường dẫn trong bảng có tiền tố `/api/v1`. Token chỉ gửi trong header
`Authorization: Bearer ...`; API xác định người sở hữu từ phiên đăng nhập,
không tin ID người dùng do trình duyệt cung cấp.

MSSV trong hồ sơ là thông tin tự khai, không phải xác minh từ Portal.
Không cho phép tự sửa email hoặc vai trò. Tỷ lệ tham gia tính từ lượt
đã check-in/hoàn thành và không đến, không phải điểm tín nhiệm chính thức.

Thông báo cá nhân được lấy từ lượt đặt thật, cập nhật khi mở chuông và mỗi
30 giây khi bảng thông báo đang mở. Tùy chọn được lưu trong PostgreSQL.
Thông báo nhắc lịch hiện là **trong ứng dụng**, chưa có worker gửi email
nhắc lịch hoặc tích hợp Zalo. SMTP dùng cho email OTP.

## Nâng cấp database hiện có

Không xóa volume và không chạy `docker compose down -v`.
Từ thư mục gốc, dùng Python trong môi trường backend:

```powershell
& backend/.venv/Scripts/python.exe scripts/upgrade-web-db.py
& backend/.venv/Scripts/python.exe scripts/upgrade-web-db.py --apply
docker compose up -d --build --no-deps backend
```

Lệnh đầu chỉ kiểm tra. Lệnh `--apply` sao lưu bằng `pg_dump` trước khi áp dụng
các migration bổ sung cho web, gồm bảng phiên đếm, cột xác minh check-in,
cột observation và hồ sơ/tùy chọn người dùng. Bản sao lưu nằm trong
`.local/db-backups/`, được bỏ qua bởi Git. Cần Docker Desktop đang chạy.
Script đọc thông tin kết nối từ `.env` ở gốc, không in mật khẩu/token.

## Kiểm tra

```powershell
& backend/.venv/Scripts/python.exe -m pytest backend/tests/test_web_integration.py backend/tests/test_auth_otp.py backend/tests/test_booking_api.py backend/tests/test_checkin_api.py backend/tests/test_checkin_librarian.py backend/tests/test_counting_session.py backend/tests/test_noshow.py -q -p no:cacheprovider
python scripts/check-web-api.py
cd frontend
npm test
npx tsc --noEmit
npm run build
```

`test_web_integration.py` chạy chuỗi OTP → sửa hồ sơ → lưu tùy chọn →
đặt phòng → lấy QR → check-in → đọc thống kê → đăng xuất, bằng HTTP và
database kiểm thử. Email và thời gian check-in được kiểm soát trong bài test;
không gửi email thật và không tạo lượt đặt thử trong database đang dùng.

Kiểm tra thủ công bằng tài khoản UTH của bạn để xác nhận SMTP gửi OTP thật.
Không dùng OTP cố định cho sinh viên hoặc bật mock để che lỗi kết nối.

Camera/CV cần gửi sự kiện thật và phòng phải có phiên đếm, sức chứa đã xác nhận.
Chưa đủ điều kiện thì hiển thị chưa có dữ liệu, không tự đặt số người là 0.
Thủ thư có thể bắt đầu phiên đếm từ trang xác minh check-in.
