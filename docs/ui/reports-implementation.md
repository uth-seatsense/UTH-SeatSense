# Thống kê & báo cáo - phạm vi triển khai

Trang `/librarian/reports` dành cho `librarian` và `admin`, dựa trên
`wireframes/Web/LIB-05-bao-cao-thong-ke.png` và các mẫu báo cáo mobile LIB-05/06.
Giữ bố cục bộ lọc, bốn chỉ số, biểu đồ theo ngày, khung giờ và bảng theo phòng.

## Dữ liệu đang sử dụng

- API `GET /api/v1/admin/bookings`, tải đủ các trang, tối đa 100 lượt mỗi yêu cầu.
- Bộ lọc cơ sở, hôm nay/tuần này/tháng này hoặc khoảng tùy chọn tối đa 31 ngày.
- Ngày báo cáo dựa trên giờ bắt đầu lượt đặt, múi giờ `Asia/Ho_Chi_Minh`.
  Bộ lọc ngày của API là UTC nên client tải cả ngày biên và lọc lại theo UTC+7.
- Tổng lượt bao gồm mọi trạng thái. Đã đến = `checked_in` + `completed`.
- Tỷ lệ vắng = `no_show` / (`checked_in` + `completed` + `no_show`).
  Mẫu số bằng 0 hiển thị chưa xác định, không suy diễn thành 0%.
- Giờ đã đặt cộng thời lượng đăng ký của `booked`, `checked_in`, `completed`;
  không phải thời lượng sử dụng thực tế.
- Biểu đồ khung giờ đếm lượt bắt đầu, không phải mật độ camera.
- CS3 không có đặt trước; trạng thái không có lượt đặt không có nghĩa khu tự học trống.

## Xuất và giới hạn

- Xuất bảng tổng hợp CSV UTF-8 có BOM, thông tin bộ lọc, không xuất danh tính sinh viên;
  escape dấu nháy và vô hiệu hóa công thức bảng tính trong nội dung văn bản.
- In / lưu PDF dùng hộp thoại in của trình duyệt, không giả định có API xuất PDF.
- Không xuất khi đang tải, lỗi, rỗng hoặc thay đổi bộ lọc chưa áp dụng.
- Nếu tải thiếu, dữ liệu phân trang không khớp hoặc vượt 10.000 bản ghi tải về,
  báo lỗi để chọn khoảng ngắn hơn; không trình bày kết quả một phần.
- Không tự động làm mới; hiển thị thời điểm tải thành công. Bấm “Xem báo cáo” để tải lại.

## Chưa có dữ liệu hỗ trợ

Chưa có API lịch sử camera để tính lấp đầy trung bình, tổng lượt phục vụ tại
khu tự học, thời gian lưu lại, mức quá tải hoặc so sánh cùng kỳ. Các con số
minh họa trong wireframe không được sử dụng làm dữ liệu vận hành.
