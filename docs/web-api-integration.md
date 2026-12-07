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
| Lịch bận phòng trong trang chi tiết (ngày UTC) | `GET /rooms/{id}/availability` |
| Thủ thư xem, lọc, phân trang lượt đặt | `GET /admin/bookings` |
| Thủ thư hủy ngoại lệ, có lý do | `POST /admin/bookings/{id}/cancel` |
| Thủ thư tạo/sửa sức chứa, đóng/bảo trì phòng | `POST /rooms`, `PATCH /rooms/{id}` |
| Thủ thư xem và lọc nhật ký chỉnh sửa | `GET /admin/audit-logs` |

Các đường dẫn trong bảng có tiền tố `/api/v1`. Token chỉ gửi trong header
`Authorization: Bearer ...`; API xác định người sở hữu từ phiên đăng nhập,
không tin ID người dùng do trình duyệt cung cấp.

Các trang `/librarian/bookings`, `/librarian/checkin`, `/librarian/reports` và
`/admin/rooms` dành cho tài khoản nhân viên có role `librarian`, bao gồm thao
tác check-in thủ công. Backend kiểm tra quyền ở từng request.
API danh sách phòng hiện chỉ trả phòng đang hoạt động; giao diện không giả
lập một danh sách đầy đủ các phòng đóng/bảo trì. Phòng vừa chỉnh vẫn được giữ
trong phiên trang quản lý để có thể mở lại.

`POST /cv/events` và `POST /cv/count-records` là luồng ingest từ dịch vụ CV,
không phải thao tác của web. Không đưa khóa ingest vào frontend hoặc gửi số
đếm giả để làm đẹp trang tổng quan. API chi tiết lượt đặt `GET /bookings/{id}`
vẫn có sẵn; lịch của web dùng dữ liệu đầy đủ từ `GET /bookings`.

Quy định hiện tại: nhóm mới tối thiểu 7 người, tối đa theo sức chứa phòng;
giao diện đặt ca kết thúc muộn nhất 19:00. CS1 có hai khu tự học 60 chỗ
và hai phòng chuyên đề 12/10 chỗ; CS3 có một khu tự học 100 chỗ.
Các thay đổi dữ liệu/ràng buộc được lưu tại migration `019`–`021`; không
chạy lại seed cũ vì có thể ghi đè cấu hình đang dùng.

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

Khi chưa có phiên đang hoạt động, sự kiện CV online đầu tiên tự tạo phiên N0=0
và được tính vào occupancy. Cách này giả định phòng trống lúc bắt đầu; nếu phòng
đã có người hoặc số đếm bị lệch, thủ thư có thể hiệu chỉnh tại trang check-in.
Sức chứa chưa xác nhận hoặc baseline chưa đáng tin cậy thì không công bố số chỗ
trống/mức đông chính thức.

## Kiểm tra đồng bộ ngày 02/12/2026

Đã cập nhật từ `origin/dev` tại `3ae8253`, giữ nguyên thay đổi giao diện
và dữ liệu cục bộ. Không push lên remote.

- Frontend: 176 test đạt; TypeScript và build đạt.
- Nhóm backend cho các luồng web, quản lý lượt đặt/phòng, OTP, check-in,
  phiên đếm và no-show: 197 đạt, 32 bỏ qua do thiếu môi trường tùy chọn.
- Smoke test qua Docker/proxy cổng 3000: 9 kiểm tra đạt, bao gồm phản hồi
  401 đúng dự kiến ở API cần đăng nhập.
- Toàn bộ backend: 326 đạt, 24 lỗi, 40 bỏ qua. Đã chạy đối chiếu một bản
  `origin/dev` sạch trong `.local`: cùng 24 lỗi, không phát sinh lỗi mới.
  Các lỗi nằm ở test CV/count-event, occupancy và rooms cũ; một số fixture
  không còn khớp schema/phiên đếm và cách cài dependency override hiện tại.
- Lint toàn frontend còn lỗi `react-hooks/set-state-in-effect` có sẵn ở
  Dashboard và trang quản lý lượt đặt. Các trang/API bổ sung được kiểm tra
  riêng; không tắt quy tắc lint toàn dự án để che lỗi.

Chưa kiểm tra gửi OTP bằng SMTP thật hoặc phát sinh sự kiện camera thật.
Không tạo tài khoản admin, không đổi vai trò người dùng và không ghi lượt đặt
thử vào database đang dùng để thực hiện các bài kiểm tra.
