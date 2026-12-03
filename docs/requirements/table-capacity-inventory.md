# Kiểm kê bàn và sức chứa sinh viên

Tài liệu đầu vào để hoàn thiện danh mục bàn trước khi triển khai chức năng đặt bàn. Chỉ đưa số liệu đã xác nhận vào phần cấu hình; không suy ra số bàn từ sức chứa phòng.

## Số liệu hiện có

| Cơ sở | Phòng/khu vực | Số bàn | Sức chứa mỗi bàn | Tổng sức chứa bàn | Trạng thái |
| --- | --- | ---: | ---: | ---: | --- |
| CS3 | Chưa phân phòng cụ thể | 9 | 20 sinh viên | 180 sinh viên | Tạm thời theo thông tin đã cung cấp; cần bổ sung phòng/tầng nếu có |
| CS1 | Chưa cung cấp | — | — | — | Chờ kiểm kê và xác nhận |

## Cần bổ sung cho CS1

Điền một dòng cho mỗi phòng hoặc khu vực có bàn cần cho đặt chỗ:

| Cơ sở | Phòng/khu vực | Tầng | Số bàn | Sức chứa mỗi bàn | Tổng sức chứa bàn | Ghi chú/nguồn xác nhận |
| --- | --- | --- | ---: | ---: | ---: | --- |
| CS1 |  |  |  |  |  |  |

Nếu các bàn trong cùng phòng có sức chứa khác nhau, ghi riêng từng nhóm bàn hoặc đánh số bàn và cung cấp sức chứa tương ứng.

## Quy tắc tính

- Tổng sức chứa bàn = tổng sức chứa của từng bàn trong phòng/khu vực.
- Khi mọi bàn có cùng sức chứa: tổng sức chứa bàn = số bàn × sức chứa mỗi bàn.
- Sức chứa bàn độc lập với giới hạn sĩ số của chức năng đặt phòng chuyên đề; cần thống nhất quy tắc nghiệp vụ trước khi kết nối dữ liệu này với API.

## Lịch sử cập nhật

| Ngày | Cơ sở/khu vực | Thay đổi | Người cung cấp/xác nhận |
| --- | --- | --- | --- |
| 30/11/2026 | CS3 | Ghi nhận tạm 9 bàn, 20 sinh viên/bàn | Người dùng cung cấp trong yêu cầu |
