# SeatSense — Phân tích video theo lô

## Vận hành

Mở /cv/B301A-L1, /cv/B301A-L2 hoặc /cv/CS3-TK1 trên web sau khi đăng nhập bằng tài khoản vận hành. Chọn Uploaded File, chọn Kaggle trong Xử lý, kiểm tra vạch đếm, hướng và số người ban đầu. Chỉ chọn clip có quyền xử lý trên Kaggle. Xác nhận lưu trữ rồi bấm Start Test một lần.

Kiểm tra tác vụ Kaggle hiển thị công việc gần nhất của tài khoản trên tất cả các phòng. Khi notebook đã vào hàng đợi, có thể đóng trang. Tại Notebook và logs, dùng điều khiển phiên của Kaggle để hủy nếu cần. Stop Test chỉ áp dụng cho Modal. Kaggle có thể phải xếp hàng, thiếu quota hoặc cấp phần cứng khác. Không tự chạy lại khi chưa kiểm tra Kaggle.

Tải counts.csv, events.jsonl và summary.json từ giao diện hoặc tab Output của notebook riêng tư. Các tác vụ trước vẫn có trong Your Work trên Kaggle. Tệp video và đầu ra được giữ riêng tư trên Kaggle đến khi chủ tài khoản xóa. Sau khi lưu báo cáo, kiểm tra đúng mã tác vụ rồi xóa dữ liệu đầu vào và đầu ra theo quy định lưu trữ. Không xóa dataset dùng chung seatsense-cv-weights-v1.

Kết quả theo lô không ghi vào dashboard trực tiếp. Webcam và video cần phát trực tiếp vẫn dùng Modal. FPS trong summary là tốc độ toàn vòng lặp giải mã, nhận diện, tracking và ghi đếm, chưa tính thời gian xếp hàng hay nạp model. Khi bỏ trống số ban đầu, occupancy là trung vị số người nhìn thấy. Khi có số ban đầu và bật vạch, occupancy bằng số ban đầu cộng IN trừ OUT, tối thiểu bằng 0.

## Cấu hình

- Chỉ backend Render nhận KAGGLE_API_TOKEN và CV_KAGGLE_OPERATOR. Khóa Kaggle có quyền tài khoản, không lưu vào mã nguồn, trình duyệt hay notebook.
- Đổi chủ tài khoản cần cập nhật OWNER và WEIGHTS trong backend/app/api/v1/endpoints/kaggle_cv.py, tạo lại dataset riêng và đối chiếu SHA-256 trong backend/app/services/kaggle_worker.txt.
- Gói weights.bin là ZIP chứa hai trọng số, wheel ultralytics 8.4.191, ultralytics-thop và lap 0.5.12 Linux x86_64 cho Python 3.11–3.13. Notebook tắt Internet và cài offline. Kiểm tra tương thích khi Kaggle đổi môi trường.
- Sau khi thay logic đếm hoặc fusion, chạy python deploy/modal/build_kaggle.py tại thư mục gốc. Kiểm tra thay đổi của kaggle_shared.txt và chạy pytest tests/test_kaggle_cv.py tests/test_webcam_routes.py trong backend.
- Kiểm tra tình trạng trên GET /api/v1/cv-batch/latest bằng phiên đăng nhập. POST /api/v1/cv-batch/{room}?ext=mp4 nhận video nhị phân và X-CV-Options. Quyền camera công khai không cấp quyền GPU.
- Giới hạn mỗi tệp 32 MiB, tối đa 36.000 khung. Yêu cầu timeout Kaggle 1.800 giây, giới hạn vòng phân tích 1.500 giây. Không bảo đảm thời gian xếp hàng. Render dùng BackgroundTasks khi chuyển dữ liệu và gửi notebook, tránh deploy lại lúc upload/preparing/launch. Nếu mất tiến trình, kiểm tra Your Work trước khi gửi lại. Chặn gửi trùng trong 30 giây và chặn tác vụ mới khi tác vụ trước chưa xong trong tối đa 2 giờ. Sau đó kiểm tra thủ công để tránh chạy chồng.
- Để tắt chức năng, gỡ token trên Render và thu hồi token SeatSense Render CV tại Kaggle Settings. Kiểm tra và dừng riêng các notebook đang chạy. Không ảnh hưởng phiên Modal.


## Kaggle · Giữ phiên (thử nghiệm riêng cho tài khoản vận hành)

1. Chọn Kaggle · Giữ phiên trong Xử lý, bấm Bật GPU một lần. Theo dõi liên kết Notebook và đợi Sẵn sàng. Trang có thể được tải lại, chọn lại chế độ để xem trạng thái.
2. Chọn USB Webcam hoặc Uploaded File, kiểm tra thông số và quyền gửi ảnh. Bấm Start Test. Mỗi nguồn có bộ đếm và tracking riêng. Dashboard nhận số liệu như khi dùng Modal. Chỉ dùng video phù hợp để cập nhật số chỗ thật.
3. Bấm Stop Test trước khi đổi nguồn. Chọn nguồn mới rồi Start Test. Chế độ này lấy mẫu hình đang phát, không bảo đảm xử lý mọi khung. Dùng chế độ theo lô cho tệp trình duyệt không giải mã được hoặc khi cần báo cáo toàn bộ khung hình.
4. Bấm Tắt GPU để đóng kết nối và yêu cầu notebook thoát. Kiểm tra trạng thái trên Kaggle. Nếu đang chờ cấp máy hoặc đang nạp model, hủy ngay trong Kaggle để tránh mất thời gian GPU. Không có thao tác hủy hàng chờ qua nút này.

Notebook riêng tư bật Internet, chỉ gắn dataset trọng số và chủ động trao đổi HTTPS với Render. Khóa ngẫu nhiên trong mã notebook chỉ dùng cho phiên hiện hành. Không chia sẻ notebook. Không gửi token tài khoản Kaggle vào notebook. Khung hình truyền theo yêu cầu, không tạo dataset video. Mỗi phiên tối đa 7200 giây chạy, tự thoát khi không nhận lệnh xử lý 300 giây, hoặc mất kết nối. Thời gian xếp hàng phụ thuộc Kaggle. Không tự tạo phiên tiếp theo.

Render cần một tiến trình duy nhất vì hàng đợi nằm trong RAM. Restart hoặc deploy làm mất phiên. Xem notebook cũ đã kết thúc trước khi bật lại. Khi đổi tên miền Render cần sửa URL ở kaggle_exchange.txt. Sau khi sửa webcam_api.py chạy lại python deploy/modal/build_kaggle.py rồi kiểm tra cả kaggle_stream.txt và kaggle_shared.txt. Chỉ dùng trong phạm vi tài khoản và điều khoản Kaggle cho phép.
