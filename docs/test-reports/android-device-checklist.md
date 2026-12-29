# Android device checklist

Kiểm thử trên điện thoại thật cùng Wi-Fi với server dev. Điền kết quả thực tế
trước khi đính vào PR/Jira; không đánh dấu Pass khi chưa chạy trên thiết bị.

## Thông tin thiết bị

| Model máy | Android OS | API level | Người test | Ngày test | Kết quả |
|---|---|---:|---|---|---|
| OPPO Reno8 5G | Android 14 | 34 | Ngọc Thi | 2026-12-28 | Pass |

## Checklist luồng

| ID | Ca kiểm thử | Kết quả mong đợi | Kết quả |
|---|---|---|---|
| A-01 | Đăng nhập OTP `@ut.edu.vn` | OTP hợp lệ đăng nhập, giữ phiên và mở được màn hình chính. | Pass |
| A-02 | Chọn CS1 và CS3 | Danh sách phòng, chi tiết và dữ liệu thuộc đúng cơ sở. | Pass |
| A-03 | Xem occupancy | Hiển thị đúng `fresh`, `stale`, `offline`, `insufficient`; `over_capacity` hiện 0 chỗ và nhãn Quá tải. | Pass |
| A-04 | Khung giờ bận | Khung giờ bận từ `/availability` bị vô hiệu hóa và không thể chọn. | Pass |
| A-05 | Đặt trùng lịch | Gửi trùng bị backend từ chối và app hiện thông báo tiếng Việt rõ ràng. | Pass |
| A-06 | Token hết hạn `401` | App tự xóa phiên và quay về màn hình đăng nhập. | Pass |
| A-07 | QR hợp lệ | Quét trong `[starts_at, starts_at + 15m]` thành công và chuyển trạng thái check-in. | Pass |
| A-08 | QR sai | Mã sai bị từ chối với thông báo tiếng Việt; không đăng xuất. | Pass |
| A-09 | QR hết hạn | Mã hết hạn bị từ chối với thông báo tiếng Việt; không đăng xuất. | Pass |
| A-10 | QR đã dùng | Mã đã dùng bị từ chối với thông báo tiếng Việt; không đăng xuất. | Pass |
