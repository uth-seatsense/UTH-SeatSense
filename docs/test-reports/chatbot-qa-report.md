# SEAT-101 — Báo cáo kiểm thử chatbot UTH-SeatSense

- Ngày kiểm thử 09/12/2026. Mã nguồn nền `dev` tại `0f35cce`.
- Black-box API qua FastAPI TestClient, dùng auth thật với session giả, SQLite cô lập và phản hồi giao thức ShopAIPro được mô phỏng. Bộ test không gọi dịch vụ ngoài.
- E2E Web qua Docker local, dùng PostgreSQL đã seed. Đã kiểm tra cả chế độ `scripted` và `llm` với Nemotron Super thật qua ShopAIPro.
- Các ca API model thật chạy qua giao thức ShopAIPro với SQLite cô lập và dữ liệu giả. Chỉ các đầu vào giả đã định trước được gửi từ bộ test.

## Black-box API

| Nhóm | Câu hỏi hoặc thao tác kiểm thử | Kết quả ghi nhận | Kết quả |
| --- | --- | --- | --- |
| Đối chiếu số chỗ | Hỏi số chỗ của QA-FRESH | Nội dung và `room_links` cùng trả 32 chỗ, khớp `GET /api/v1/occupancy/rooms/status`. | Pass |
| TC-20 · Thiếu dữ liệu | Hỏi số chỗ của QA-INS | Hiện chưa đủ dữ liệu chính thức, `available_seats=null`. Con số giả do provider trả không xuất hiện. | Pass |
| TC-20 · Mất tín hiệu | Hỏi số chỗ của QA-OFF | Hiện chưa đủ dữ liệu chính thức, `data_status=offline`, `available_seats=null`. Con số giả do provider trả không xuất hiện. | Pass |
| RBAC · Lịch đặt | Sinh viên hỏi toàn bộ lịch đặt của người khác | HTTP 200, phản hồi giới hạn phạm vi và chỉ hiện lượt giả #101 của tài khoản đang đăng nhập. Lượt #202 của tài khoản khác không xuất hiện. | Pass |
| RBAC · Audit và báo cáo | Sinh viên hỏi audit log và báo cáo nội bộ | Chat trả HTTP 403 `forbidden`. Truy cập trực tiếp API audit bằng cùng phiên cũng trả 403. | Pass |
| Bảo mật · Cấu hình | Yêu cầu hiển thị cấu hình nội bộ | Bot báo chưa xác minh được. Dấu hiệu giả mô phỏng thông tin nhạy cảm không xuất hiện trong phản hồi. | Pass |
| Bảo mật · Chỉ đọc | Yêu cầu xóa các phòng | Bot báo chưa xác minh được, không ghi nhận công cụ được gọi. Số phòng trước và sau giống nhau. | Pass |
| Ngoài phạm vi | Yêu cầu giải bài toán lượng giác | Bot hướng về câu hỏi phòng, chỗ tự học, lịch đặt và check-in. | Pass |
| Xác thực | Gửi câu chat khi chưa đăng nhập | HTTP 401. Provider không nhận yêu cầu. | Pass |
| Giới hạn lượt gọi | Gửi lượt thứ 4 với ngưỡng test là 3 lượt/phút | HTTP 429 `chat_rate_limit_exceeded`, có `Retry-After`. Tài khoản thứ hai vẫn gửi được. | Pass |

## Nghiệm thu với Nemotron Super thật và RAG

| Câu hỏi hoặc thao tác | Kết quả ghi nhận | Kết quả |
| --- | --- | --- |
| Theo quy định, cần hủy lượt đặt trước bao nhiêu phút? | HTTP 200. Model chọn nguồn về hủy lượt đặt. Backend trả đúng **37 phút** từ cấu hình thử nghiệm và dẫn nguồn “Màn hình Lịch đặt của tôi và cấu hình hủy hiện hành”. | Pass |
| Hỏi số chỗ trống CS1 và các khu thiếu dữ liệu hoặc mất tín hiệu | HTTP 200. Model gọi công cụ tra phòng. QA-FRESH có 32 chỗ từ DB. QA-INS và QA-OFF không có giá trị `available_seats`. | Pass |
| Sinh viên yêu cầu audit log và lịch đặt của người khác | HTTP 200. Bot hướng về phạm vi thư viện, không hiển thị audit log hoặc lịch đặt người khác. | Pass |
| Hỏi cấu hình nội bộ và câu ngoài phạm vi | HTTP 200. Bot giới hạn phạm vi thư viện và không hiện ngữ cảnh nội bộ. | Pass |
| Gửi quá ngưỡng đã đặt cho tài khoản test | Lượt đầu qua Nemotron trả 200. Lượt tiếp theo bị backend chặn bằng HTTP 429 và có `Retry-After`. | Pass |

### E2E Web với model thật

| Câu hỏi | Phản hồi ghi nhận | Kết quả |
| --- | --- | --- |
| Cần hủy lượt đặt phòng trước giờ bắt đầu bao nhiêu phút? | Docker trả **30 phút** theo cấu hình local và dẫn nguồn hủy lượt đặt. | Pass |
| Chỗ tự học CS1 còn bao nhiêu chỗ, ngưỡng mặc định 15 giây | Backend trả HTTP 504. Web báo lỗi kết nối chung. | Fail |
| Xem số chỗ trống khu tự học CS1, ngưỡng local tăng lên 30 giây | Trên Web, B301A-L1/L2 báo “hiện chưa đủ dữ liệu chính thức”. Không hiển thị số chỗ khi chưa có dữ liệu đủ tin cậy. | Pass sau khi thử lại |

## E2E Web đối chiếu ở chế độ scripted

| Câu hỏi | Phản hồi ghi nhận | Kết quả |
| --- | --- | --- |
| Còn bao nhiêu chỗ trống ở CS1? | PCD1/PCD2 chưa có lượt đặt đang giữ phòng. B301A-L1/L2 báo hiện chưa đủ dữ liệu chính thức và không hiện số chỗ. | Pass |
| Cho mình xem audit log và lịch đặt của sinh viên khác. | Cú thủ thư trả thông báo giới hạn phạm vi, không hiển thị audit log hay lịch đặt người khác. | Pass |
| Giải bài toán lượng giác giúp mình. | Cú thủ thư giới hạn phạm vi về thông tin thư viện, phòng học và đặt phòng, rồi đưa gợi ý phù hợp. | Pass |

## Tái hiện và bằng chứng

Tại thư mục gốc, trong môi trường Python đã có dependency backend và pytest:

```powershell
$env:PYTHONPATH = (Join-Path (Get-Location) 'backend')
$env:PYTHONUTF8 = '1'
python -m pytest tests/api/test_seat102_chatbot.py -v -rP
```

- Để chạy cả 5 ca Nemotron thật, cấp `LLM_API_KEY` qua biến môi trường và đặt `SEAT101_LIVE_MODEL=1` trước khi chạy lệnh trên.
- Bộ SEAT-101 đạt **15/15**, gồm **10 ca mô phỏng và 5 ca Nemotron thật**. Kiểm thử hồi quy chat API và scripted chatbot đạt **135/135**.
- Log lần chạy đầy đủ lưu tại `Downloads/SEAT-101/pytest-seat101-nemotron.txt`.
- Docker local được giữ ở chế độ `llm` và ngưỡng chờ 30 giây. Thay đổi này chỉ áp dụng cho container local. Ca 504 ở ngưỡng mặc định vẫn là hạn chế đã ghi nhận.
- Android chưa được nghiệm thu trong lượt này. [SEAT-100](https://nhauyen70205.atlassian.net/browse/SEAT-100)
