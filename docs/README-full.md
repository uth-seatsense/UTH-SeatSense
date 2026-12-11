# UTH-SeatSense

Hệ thống theo dõi mật độ phòng đọc và đặt phòng học nhóm tại Thư viện Đại học Giao thông vận tải TP. Hồ Chí Minh (UTH).

**Công nghệ:** YOLOv8n + ByteTrack (CV), FastAPI (Backend), PostgreSQL (Database), React (Frontend), Docker Compose

---

## Mục lục

- [Yêu cầu môi trường](#yêu-cầu-môi-trường)
- [Cài đặt nhanh (15 phút)](#cài-đặt-nhanh-15-phút)
- [Kiểm tra hệ thống](#kiểm-tra-hệ-thống)
- [Cổng truy cập](#cổng-truy-cập)
- [Chạy Computer Vision](#chạy-computer-vision)
- [Chạy kiểm thử](#chạy-kiểm-thử)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Dừng và khởi động lại](#dừng-và-khởi-động-lại)
- [Quy ước làm việc](#quy-ước-làm-việc)
- [Xử lý lỗi](#xử-lý-lỗi)
- [Tài liệu chi tiết](#tài-liệu-chi-tiết)

---

## 1. Giới thiệu dự án

**UTH-SeatSense** (đề tài D6) là hệ thống theo dõi mật độ sử dụng phòng đọc và đặt phòng học nhóm tại Thư viện UTH, dựa trên xử lý hình ảnh và hệ thống quản lý dữ liệu.

Mục tiêu của dự án:

- Phát hiện và đếm số người từ camera hoặc video bằng Computer Vision.
- Tiếp nhận, xử lý và lưu trữ dữ liệu đếm người.
- Hiển thị số chỗ trống và mức độ đông của phòng đọc gần thời gian thực trên web.
- Cho phép sinh viên đặt phòng học nhóm theo khung giờ, check-in bằng QR, tự động nhả phòng khi quá hạn.
- Cung cấp dashboard thống kê cho thủ thư (mật độ theo giờ/ngày, tỷ lệ sử dụng phòng, tỷ lệ no-show).
- Dùng Docker Compose cho các service hỗ trợ phát triển; việc dùng webcam cần tiến trình CV có quyền truy cập camera.

## 2. Kiến trúc tổng quan

| Thành phần | Vai trò | Công nghệ |
|---|---|---|
| CV/AI (`cv/`) | Phát hiện và theo dõi người, đếm vào/ra qua đường ảo | Camera + YOLOv8n + ByteTrack |
| Backend (`backend/`) | Tiếp nhận dữ liệu đếm, xử lý nghiệp vụ (đặt phòng, check-in, nhả phòng), cung cấp API | FastAPI |
| PostgreSQL | Lưu trữ dữ liệu hệ thống | Docker image `postgres:16.6-alpine` |
| Frontend (`frontend/`) | Hiển thị chỗ trống, đặt phòng, check-in QR, dashboard thủ thư | React + Vite (JavaScript), theo SRS 1.9 |
| Docker | Đóng gói và chạy các dịch vụ | Docker Compose |

**Phương án đã chốt:** nhóm chọn **Phương án B** (phương án hai trong Project Charter): đếm người bằng camera + YOLOv8n + ByteTrack, đếm khi người cắt đường ảo. Docker Compose hỗ trợ chạy các service scaffold; CV cần chạy trên máy có webcam khi kiểm thử camera. Phương án A (cảm biến) không nằm trong phạm vi của repository này.

Luồng xử lý:

1. Thành phần CV/AI nhận hình ảnh từ camera (hoặc video quay sẵn khi đánh giá), đếm người vào/ra.
2. CV/AI chỉ gửi **con số** (không gửi hình ảnh/video) lên Backend.
3. Backend tiếp nhận và xử lý dữ liệu.
4. PostgreSQL lưu trữ dữ liệu.
5. Frontend gọi API Backend để lấy dữ liệu và hiển thị.

```text
[Camera + YOLOv8n + ByteTrack] -> (số lượng vào/ra) -> Backend (FastAPI) -> PostgreSQL -> Frontend (web)
```

CV/AI gửi dữ liệu bằng HTTP JSON. Route đang có là
`POST /api/v1/cv/count-records` với CountResult batch; route sự kiện
`POST /api/v1/cv/events`, API key và hàng đợi bền vững là mục tiêu Sprint 4,
chưa được xem là đã tích hợp. Xem [API contract](architecture/api-contracts.md)
và [sequence CV](architecture/system-architecture.md).

**Nguyên tắc giảm tải cho CV/AI** (theo Project Charter):

- Dùng YOLOv8n, độ phân giải đầu vào 320–416 px, xử lý 3–5 khung hình/giây.
- Cắt vùng quan tâm quanh cửa; có thể xuất sang ONNX/OpenVINO.
- Phần đánh giá chạy offline trên video quay sẵn; phần demo trực tiếp chạy ở mức nhẹ.

**Quyền riêng tư:**

- Camera đặt trên cao nhìn xuống, xử lý ngay trên máy, **không lưu video**, không nhận diện khuôn mặt hay danh tính.
- Chỉ lưu số liệu tổng hợp ẩn danh. Dữ liệu đặt phòng gắn với mã sinh viên được thu thập tối thiểu.

Theo SRS 1.9, CV dùng webcam/video trên máy chạy CV ngoài Docker; Compose có
service CV scaffold để kiểm tra API nhưng không chứng minh camera đã được tích
hợp trong container. Cấu hình đầu vào hiện trạng xem tại [cv/README.md](../cv/README.md).

> Các thành phần được triển khai và tích hợp theo tiến độ phát triển thực tế.

## 3. Cấu trúc repository

```text
UTH-SeatSense/
  cv/         thị giác máy tính (YOLO), đánh giá
  backend/    FastAPI, CSDL
  frontend/   web, dashboard
  docs/       tài liệu, quyết định kiến trúc, báo cáo
```

Compose chính ở `docker-compose.yml` tại thư mục gốc repository.

Quy tắc:

- Mỗi thư mục có `README.md` hướng dẫn chạy ngắn gọn.
- Mỗi người chủ yếu sửa thư mục của mảng mình. Muốn sửa thư mục của người khác phải qua Pull Request và báo chủ mảng đó.
- Quyết định kiến trúc ghi vào `docs/decisions.md`.

## 4. Yêu cầu môi trường

- Git.
- Docker Desktop.
- Docker Compose (thường được tích hợp trong Docker Desktop).
- Visual Studio Code hoặc IDE tương đương.
- Kết nối Internet khi clone repository và tải Docker images.

Sau khi cài đặt, mở Terminal hoặc PowerShell và kiểm tra:

```bash
git --version
docker --version
docker compose version
```

Nếu các lệnh trả về phiên bản tương ứng, môi trường đã nhận diện được các công cụ cần thiết.

## 5. Cài đặt Git và Docker Desktop

### Git

1. Truy cập https://git-scm.com/downloads
2. Tải phiên bản phù hợp với hệ điều hành và cài đặt theo hướng dẫn.
3. Kiểm tra: `git --version`

### Docker Desktop

1. Truy cập https://www.docker.com/products/docker-desktop/
2. Tải Docker Desktop phù hợp với hệ điều hành, cài đặt và khởi động. Trên
   Windows, nếu được hỏi, chọn **Use WSL 2 instead of Hyper-V**.
3. Nếu Docker Desktop yêu cầu WSL 2 nhưng máy chưa có, mở PowerShell với quyền
   Administrator, chạy `wsl --install`, khởi động lại máy nếu được yêu cầu rồi
   mở lại Docker Desktop.
4. Chờ Docker Desktop báo Docker Engine đang chạy, sau đó mở PowerShell và
   kiểm tra:

```powershell
docker --version
docker compose version
docker info
```

Nếu `docker info` hoạt động bình thường, Docker Engine đã sẵn sàng.

## 6. Thiết lập Git cho thành viên

Thực hiện một lần cho mỗi thành viên.

1. Có tài khoản GitHub, được mời vào organization `uth-seatsense` (quyền Write) và vào Jira site của nhóm.
2. Cấu hình Git bằng **đúng email của tài khoản Jira**:

```bash
git config --global user.name 'Ho Ten'
git config --global user.email 'email-jira-cua-ban@gmail.com'
```

Sai email thì tên và ảnh không hiện trong Jira, smart commit cũng không chạy.

## 7. Clone repository

Clone vào thư mục riêng (không clone vào thư mục đang chứa file khác):

```bash
git clone https://github.com/uth-seatsense/UTH-SeatSense.git
cd UTH-SeatSense
```

Chuyển sang nhánh `dev`:

```bash
git fetch origin
git checkout dev
git pull origin dev
```

Nếu máy chưa có nhánh `dev` ở local:

```bash
git checkout -b dev origin/dev
```

Kiểm tra:

```bash
git branch -a
git status
```

> **Lưu ý:** `dev` là nhánh tích hợp để phát triển. Không push trực tiếp lên `dev` hoặc `main`. Mọi thay đổi làm trên nhánh công việc riêng và gửi Pull Request (xem [mục 12](#12-quy-ước-làm-việc-nhóm-git-và-jira)).

## 8. Cấu hình biến môi trường

File `.env` chứa các biến cấu hình ứng dụng. File `.env.example` là mẫu ban đầu.

1. Kiểm tra thư mục gốc có file `.env.example`.
2. Tạo file `.env`:

   Windows PowerShell:
   ```powershell
   Copy-Item .env.example .env
   ```

   macOS/Linux:

   ```bash
   cp .env.example .env
   ```

3. Mở `.env` và cập nhật giá trị phù hợp với môi trường phát triển. Thay
   `POSTGRES_PASSWORD` bằng mật khẩu phát triển riêng. Dùng mật khẩu gồm chữ
   và số để tránh ký tự đặc biệt gây lỗi trong URL kết nối database. Không
   chia sẻ hoặc commit file `.env`.

| Biến | Dịch vụ sử dụng | Ý nghĩa | Giá trị mẫu |
|---|---|---|---|
| `POSTGRES_DB` | PostgreSQL, Backend | Tên cơ sở dữ liệu | `seatsense` |
| `POSTGRES_USER` | PostgreSQL, Backend | Tên người dùng cơ sở dữ liệu | `seatsense` |
| `POSTGRES_PASSWORD` | PostgreSQL, Backend | Mật khẩu phát triển cục bộ | Thay bằng mật khẩu riêng |
| `POSTGRES_PORT` | PostgreSQL | Cổng trên máy host | `5432` |
| `BACKEND_PORT` | Backend | Cổng API trên máy host | `8000` |
| `CV_PORT` | CV/AI | Cổng API trên máy host | `8001` |
| `FRONTEND_PORT` | Frontend | Cổng web trên máy host | `3000` |
| `VITE_API_BASE_URL` | Frontend | Đường dẫn API | `/api/v1` |
| `VITE_BACKEND_PROXY_TARGET` | Frontend | URL Backend trong Docker network | `http://backend:8000` |

**Lưu ý bảo mật:**

- Không commit file `.env`. File này đã nằm trong `.gitignore`.
- Không đưa mật khẩu Wi-Fi, API key, token, thông tin đăng nhập cơ sở dữ liệu lên GitHub.
- Khi thêm biến mới, cập nhật `.env.example` (không chứa giá trị thật) để các thành viên khác cấu hình được.
- Các biến phải thống nhất với cấu hình Docker Compose và từng dịch vụ.

## 9. Khởi chạy dự án bằng Docker Compose

Thực hiện tại thư mục chứa file `compose.yaml`, `compose.yml`, `docker-compose.yaml` hoặc `docker-compose.yml`.

### 9.0. Các dịch vụ chạy bằng Docker

| Thành phần | Thư mục mã nguồn | Tên dịch vụ trong Compose | Ghi chú |
|---|---|---|---|
| CV/AI | `cv/` | `cv` | API scaffold; camera/video chưa được tích hợp |
| Backend (FastAPI) | `backend/` | `backend` | API scaffold; chờ PostgreSQL và CV healthy |
| PostgreSQL | Image `postgres:16.6-alpine` | `db` | Chờ healthcheck; dữ liệu lưu ở volume `postgres_data` |
| Frontend | `frontend/` | `frontend` | Dashboard đang phát triển; chờ Backend healthy |
| Adminer | Image `adminer:4.8.1` | `adminer` | Công cụ quản lý database qua web; chờ db healthy |

Các service giao tiếp nội bộ qua network bridge `seatsense_network`. Backend kết
nối PostgreSQL bằng hostname `db`; Frontend proxy đường dẫn `/api` tới hostname
`backend`.

Không cần cài Node.js, Python hoặc PostgreSQL trên máy host để khởi động các
service scaffold bằng Docker Compose. Chạy frontend test/lint trực tiếp cần
Node.js; chạy CV với webcam ngoài Docker cần Python và các dependency theo
hướng dẫn tại `cv/README.md`.

### 9.1. Kiểm tra cấu hình

```bash
docker compose config
```

Chạy lệnh tại thư mục gốc repository, nơi có `docker-compose.yml`. Nếu có lỗi,
kiểm tra file Compose và biến môi trường trước khi tiếp tục.

### 9.2. Khởi chạy

```bash
docker compose up --build -d
```

- `up`: tạo và khởi chạy các dịch vụ.
- `--build`: build lại image khi cần.
- `-d`: chạy nền để có thể tiếp tục dùng terminal. Bỏ `-d` nếu muốn xem log
  trực tiếp trong terminal.

Trên Windows, chạy các lệnh trong PowerShell từ thư mục gốc dự án. Lần chạy
đầu Docker sẽ tải images và build ứng dụng nên có thể mất vài phút.

Các dịch vụ hiện cung cấp PostgreSQL, health check và API scaffold; chức năng đặt phòng, check-in, phát hiện mật độ, xác thực và dashboard chưa được triển khai.

### 9.3. Kiểm tra trạng thái

```bash
docker compose ps
```

Đợi `db`, `cv` và `backend` báo `healthy`, đồng thời `frontend` ở trạng thái
`running`. Có thể xem trạng thái container và log trong tab **Containers** của
Docker Desktop.

### 9.4. Xem log

```bash
docker compose logs                  # tất cả dịch vụ
docker compose logs -f               # theo dõi liên tục
docker compose logs -f <service_name>  # một dịch vụ cụ thể
```

Tên dịch vụ trong file Compose: `db`, `backend`, `cv`, `frontend`.

### 9.5. Khởi động lại

```bash
docker compose restart
docker compose restart <service_name>
```

### 9.6. Dừng dự án

```bash
docker compose down
```

Lệnh này dừng và xóa container cùng network `seatsense_network`. Dữ liệu trong volume thường vẫn được giữ.

> **Không dùng `docker compose down -v` nếu chưa chắc chắn**, vì lệnh này có thể xóa volume chứa dữ liệu cơ sở dữ liệu.

Nếu muốn khởi tạo database từ đầu và chấp nhận xóa toàn bộ dữ liệu cục bộ, chạy:

```bash
docker compose down -v
docker compose up --build -d
```

### 9.7. Khởi tạo CSDL và seed

Khi volume PostgreSQL mới được tạo, Compose chạy các script trong
`database/init/` theo thứ tự tên. Bao gồm chuyển khóa `count_events` sang UUID,
chuẩn hóa loại phòng, tạo dữ liệu CS1/CS3 và bốn phòng mẫu `free_area` /
`topic_room`. Tạo `.env` từ `.env.example`, thay mật khẩu PostgreSQL mẫu bằng
giá trị riêng, rồi khởi động:

```bash
docker compose up -d --build
```

`docker compose down` rồi `docker compose up -d` giữ volume và dữ liệu. Chỉ
dùng `docker compose down -v` khi chủ ý xóa toàn bộ database phát triển và
chấp nhận nạp lại schema/seed. Volume đã tồn tại không tự chạy các script mới;
sao lưu trước rồi áp migration `010`–`012` lần lượt theo
[hướng dẫn Database](../database/README.md).

## 10. Cổng truy cập

| Thành phần | Cổng | Địa chỉ truy cập |
|---|---|---|
| Frontend | `3000` | <http://localhost:3000> |
| Backend API | `8000` | <http://localhost:8000/docs> |
| PostgreSQL | `5432` | Không truy cập bằng trình duyệt |
| CV/AI | `8001` | <http://localhost:8001/docs> |
| Adminer (Database UI) | `8080` | <http://localhost:8080> |

Để xác định cổng thực tế, chạy `docker compose ps` và kiểm tra phần `ports` trong file Compose cùng các biến môi trường liên quan.

### Sử dụng Adminer để quản lý database

Adminer là công cụ quản lý database qua web, cho phép xem, tìm kiếm, chỉnh sửa và truy vấn dữ liệu PostgreSQL.

**Cách truy cập:**

1. Đảm bảo các dịch vụ đang chạy: `docker compose ps`
2. Mở trình duyệt và truy cập <http://localhost:8080>
3. Đăng nhập với thông tin từ file `.env`:
   - **System:** PostgreSQL
   - **Server:** `db`
   - **Username:** Giá trị của `POSTGRES_USER` (mặc định: `seatsense`)
   - **Password:** Giá trị của `POSTGRES_PASSWORD` trong file `.env`
   - **Database:** Giá trị của `POSTGRES_DB` (mặc định: `seatsense`)

**Chức năng chính:**

- **Xem cấu trúc bảng:** Chọn database > chọn tên bảng để xem cấu trúc và dữ liệu
- **Truy vấn SQL:** Chọn "SQL command" để chạy câu lệnh SQL tùy chỉnh
- **Tìm kiếm dữ liệu:** Chọn bảng > "Select data" để lọc và tìm kiếm
- **Xuất dữ liệu:** Chọn "Export" để xuất dữ liệu ra SQL hoặc CSV
- **Xem quan hệ:** Adminer tự động hiển thị foreign key relationships

**Lưu ý:**
- Chỉ sử dụng cho môi trường phát triển cục bộ
- Không expose Adminer ra internet vì lý do bảo mật
- Thao tác cẩn thận khi xóa hoặc sửa dữ liệu trực tiếp



### Gmail SMTP for OTP

Set SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_STARTTLS=true. Set SMTP_USERNAME and SMTP_FROM_EMAIL to the Gmail account that sends mail, and SMTP_PASSWORD to its Google App Password. The app sends the OTP to the student email entered in the login screen. Workspace administrators may need to enable SMTP access.

## 11. Trạng thái chức năng

Đây là hướng dẫn chạy, không phải nguồn trạng thái Jira. Bảng dưới chỉ ghi
trạng thái bằng chứng tìm thấy trong repository khi cập nhật tài liệu; xem Jira
để biết task hiện hành. Không suy ra chức năng hoàn tất từ một bản kế hoạch.

| Nhóm | Nội dung cần làm | Trạng thái |
|---|---|---|
| CV/AI | Phát hiện, theo dõi, đếm người và gửi sự kiện | CV có các luồng thử; SEAT-51/52 là backlog Sprint 4, chưa có bằng chứng nghiệm thu mới trong test report |
| Backend | API occupancy/CV | Một số handler scaffold/CountResult có; event API Sprint 4 và per-room contract cần đối chiếu OpenAPI |
| Backend | Đặt phòng, check-in QR, no-show | Chưa có bằng chứng project-level trong [test report](test-report.md) |
| Database | Schema, seed và persistence | Có migrations/seed hiện hành; target CountEvent, N0 và occupancy cần đồng bộ theo thiết kế Sprint 4 |
| Frontend | Danh sách/tình trạng phòng và đặt phòng | Dashboard occupancy hiện có; các trang nghiệp vụ còn được ghi là scaffold/placeholder |
| Frontend | Dashboard thống kê cho thủ thư | Chưa có kết quả kiểm thử project-level được ghi nhận |
| Tích hợp | CV → Backend → PostgreSQL → Frontend | Chưa có kết quả end-to-end Go/No-go được ghi nhận trong test report |
| Docker | Chạy các service scaffold bằng `docker compose up -d --build` | Compose khai báo healthcheck; lần kiểm tra này chưa chạy Docker integration test. |
| Thực nghiệm | Đối chiếu với đếm tay, thử nghiệm người dùng (SUS) | Có ghi nhận thử sơ bộ trong kế hoạch thực nghiệm; chưa kết luận AT-01/02/03 hoặc SUS đạt |

### Chỉ tiêu mục tiêu (theo Project Charter)

| Chỉ số | Mục tiêu | Kết quả đo được |
|---|---|---|
| Sai số đếm | Mục tiêu tạm ≤ 10%; cách đo AT-01 | Chưa có kết quả chính thức; xem [kế hoạch thực nghiệm](reports/experiment-plan.md) |
| Độ trễ cập nhật | Mục tiêu tạm p95 ≤ 5 giây; AT-02 | Chưa đo end-to-end |
| Tốc độ xử lý CV/AI | Mục tiêu tạm trung vị ≥ 5 FPS ở khoảng 416 px; AT-03 | Có phép đo detector sơ bộ nhưng không đại diện toàn luồng |
| Trải nghiệm người dùng | Mục tiêu SUS ≥ 70; AT-04 | Chưa có kết quả khảo sát |

Các mục tiêu AT/NFR đang chờ xác nhận theo SRS; không coi là kết quả nghiệm thu.

## 12. Quy ước làm việc nhóm (Git và Jira)

Áp dụng cho mọi thành viên. Bản chuẩn nằm trong
[conventions.md](conventions.md); muốn đổi quy ước cần ghi nhận quyết định
thực tế theo quy trình nhóm.

### 12.1. Quy ước Jira

**Ba cấp công việc**

| Cấp | Dùng cho | Ví dụ |
|---|---|---|
| Epic | Một mảng lớn của dự án | CV/AI (phát hiện và đếm người) |
| Story | Một kết quả có giá trị, làm xong trong 1 sprint | Phát hiện được người trong video mẫu |
| Task (sub-task) | Một bước nhỏ, một người làm, 1–2 ngày | Viết hàm đọc khung hình từ video |

Nhánh Git và Pull Request luôn gắn với mã của Task đang làm. Story và Epic do nhóm trưởng chuyển Done sau khi mọi Task con xong và đã demo.

**Tiêu đề và mô tả**

- Tiêu đề bắt đầu bằng động từ, nêu rõ đối tượng, dưới 80 ký tự. Ví dụ: *Viết endpoint POST /events nhận sự kiện vào/ra*.
- Mô tả ghi mục tiêu và **tiêu chí hoàn thành** dạng gạch đầu dòng.
- Mỗi issue có đúng **một người phụ trách** (Assignee).

**Ý nghĩa các cột trên bảng**

| Cột | Ý nghĩa | Ai chuyển |
|---|---|---|
| To Do | Đã vào sprint, chưa bắt đầu | Nhóm trưởng |
| In Progress | Đang làm | Tự động khi tạo nhánh có mã issue |
| In Review | Đã mở Pull Request, chờ review | Tự động khi mở PR |
| Done | PR đã merge | Tự động khi merge PR |

**Ước lượng và nhãn**

- Story point theo dãy **1, 2, 3, 5, 8**: 1 là dưới nửa ngày, 2 khoảng một ngày, 3 một đến hai ngày, 5 khoảng ba ngày. Việc lớn hơn 5 cố gắng tách nhỏ; lớn hơn 8 bắt buộc tách.
- Nhãn vai trò: `PM`, `CV`, `BE`, `FE`. Nhãn sprint: `Sprint-0`, `Sprint-1`, ...

**Nguyên tắc làm việc**

- Không làm việc không có issue. Việc phát sinh thì tạo issue trước.
- Mỗi người tối đa **2 việc In Progress** cùng lúc.
- Vướng quá một ngày: comment trên issue, gắn tên người liên quan và báo trong standup.
- **Definition of Ready:** có tiêu đề rõ, tiêu chí hoàn thành, ước lượng, người nhận.
- **Definition of Done:** code đã review và merge, chạy được, có bằng chứng (ảnh, video ngắn hoặc bảng số liệu), có ghi chú tài liệu nếu thay đổi cách dùng.

### 12.2. Quy ước Git

**Nhánh**

| Nhánh | Mục đích | Quy tắc |
|---|---|---|
| `main` | Bản ổn định để demo và nộp | Cấm push trực tiếp. Chỉ merge từ `dev` qua PR do nhóm trưởng duyệt |
| `dev` | Nơi gộp công việc hằng ngày | Cấm push trực tiếp, chỉ merge qua PR |
| `feat/SEAT-x-ten-ngan` | Làm tính năng | Tạo từ `dev` |
| `fix/SEAT-x-ten-ngan` | Sửa lỗi | Tạo từ `dev` |
| `docs/SEAT-x-ten-ngan` | Tài liệu, báo cáo | Tạo từ `dev` |

Đặt tên nhánh theo `<loại>/SEAT-<số>-<mô-tả-ngắn>`, ví dụ:
`feat/SEAT-12-api-nhan-su-kien`. Mã issue phải viết hoa đúng (`SEAT-12`).
Không dùng `feature/` thay cho loại `feat`.

**Commit**

Dạng: `SEAT-x loai: noi dung ngan`

| Loại | Dùng khi |
|---|---|
| `feat` | Thêm tính năng |
| `fix` | Sửa lỗi |
| `docs` | Sửa tài liệu |
| `refactor` | Sắp xếp lại code, không đổi chức năng |
| `test` | Thêm hoặc sửa kiểm thử |
| `chore` | Việc lặt vặt (cấu hình, thư viện) |

```bash
git commit -m 'SEAT-12 feat: them endpoint nhan su kien vao ra'
git commit -m 'SEAT-12 fix: sua loi dem trung khi 2 nguoi di sat nhau'
```

- Viết tiếng Việt không dấu hoặc tiếng Anh, tối đa khoảng 72 ký tự.
- Mỗi commit một thay đổi có ý nghĩa; commit thường xuyên.
- Có thể ghi chú lên Jira từ commit: `SEAT-12 #comment da xong phan luu CSDL #time 2h`.
- **Không** dùng `#done` hay `#in-progress` trong commit, vì trạng thái do tự động hóa quản lý.

**Không đưa vào Git**

- Mật khẩu Wi-Fi, API key, token: để trong `.env` (đã có trong `.gitignore`), kèm `.env.example` không chứa giá trị thật.
- **Video và ảnh quay trong thư viện:** không commit vì liên quan quyền riêng tư. Lưu cục bộ, xóa sau khi xử lý xong.
- File lớn (model `.pt`, dữ liệu thô trên 50 MB): để trên Google Drive, ghi link trong `docs/`.
- File sinh tự động: `__pycache__`, `node_modules`, `.venv`, thư mục build.

### 12.3. Quy trình cho mỗi công việc

1. Nhận Task trên Jira, gán tên mình, đảm bảo thẻ đang ở **To Do**.
2. Cập nhật `dev`:

   ```bash
   git checkout dev
   git pull
   ```

3. Tạo nhánh có mã issue (Jira tự chuyển thẻ sang **In Progress**):

   ```bash
   git checkout -b feat/SEAT-12-api-nhan-su-kien
   ```

4. Làm việc, commit thường xuyên theo quy ước ở trên.
5. Trước khi push, lấy `dev` mới nhất để giảm xung đột:

   ```bash
   git fetch origin
   git merge origin/dev
   ```

6. Push nhánh:

   ```bash
   git push -u origin feat/SEAT-12-api-nhan-su-kien
   ```

7. Mở Pull Request vào `dev` (Jira tự chuyển thẻ sang **In Review**).
8. Sau khi được duyệt, bấm **Squash and merge**, xóa nhánh (Jira tự chuyển thẻ sang **Done**). Về máy:

   ```bash
   git checkout dev
   git pull
   ```

### 12.4. Pull Request

- **Tiêu đề** có mã issue: `SEAT-12 Them endpoint nhan su kien`.
- **Base** là `dev` (riêng PR từ `dev` vào `main` do nhóm trưởng tạo khi chốt mốc).
- **Mô tả** phải theo đúng các heading và checklist tại
  [mẫu Pull Request](../.github/pull_request_template.md); không thay bằng mẫu
  rút gọn riêng trong README.

- Một PR chỉ giải quyết **một issue** và nên nhỏ (khoảng dưới 300 dòng thay đổi nếu có thể).
- Cần **ít nhất một người khác** review. Tác giả không tự merge PR của mình.
- Người được nhờ review trả lời trong vòng **24 giờ**.
- **Checklist review:** chạy được theo mục "Cách kiểm tra", đúng yêu cầu issue, không lộ bí mật hay dữ liệu cá nhân, tên rõ ràng, không có file thừa.
- Merge bằng **Squash and merge**, giữ mã issue ở đầu thông điệp commit gộp.

### 12.5. Tự động hóa Jira và GitHub

| Sự kiện trên GitHub | Jira tự chuyển | Điều kiện |
|---|---|---|
| Tạo nhánh có mã issue | To Do -> In Progress | Thẻ đang ở To Do |
| Mở Pull Request có mã issue | In Progress hoặc To Do -> In Review | Thẻ đang ở một trong hai cột này |
| Merge Pull Request | In Review hoặc In Progress -> Done | Thẻ đang ở một trong hai cột này |

- Chỉ chạy khi tên nhánh hoặc tiêu đề PR chứa **mã issue đúng, viết hoa**.
- Tự động hóa chỉ phản ứng với sự kiện **mới**. Tạo issue **trước** khi tạo nhánh.
- Thẻ không tự chuyển: kiểm tra mã, kiểm tra thẻ có đang ở đúng cột điều kiện không, rồi xem **Space settings -> Automation -> Audit log**.
- Chỉ kéo thẻ tay khi cần, ví dụ PR bị từ chối thì kéo về In Progress.

### 12.6. Nhịp làm việc theo sprint (1 tuần)

| Buổi | Thời gian | Nội dung |
|---|---|---|
| Sprint Planning | Thứ Hai, 30 phút | Chọn việc từ Backlog, giao người, ước lượng |
| Daily Standup | 15 phút mỗi ngày (hoặc nhắn trong nhóm chat) | Hôm qua làm gì, hôm nay làm gì, đang vướng gì |
| Sprint Review và Retro | Cuối tuần, 45 phút | Demo kết quả thật, rút kinh nghiệm |

### 12.7. Checklist trước khi push

- [ ] Tên nhánh và commit có đúng mã issue, viết hoa.
- [ ] Code chạy được trên máy mình.
- [ ] Không có bí mật, video, ảnh thư viện hay file lớn trong thay đổi (`git status`).
- [ ] Đã `git merge origin/dev` và xử lý xung đột.
- [ ] Issue Jira đã gán tên mình và có tiêu chí hoàn thành.

### 12.8. Ứng xử trong nhóm

- Review code để cải thiện sản phẩm, không để chê người. Góp ý cụ thể, lịch sự.
- Báo sớm khi trễ hoặc vướng.
- Tôn trọng quyền riêng tư: không chia sẻ dữ liệu khảo sát có thông tin cá nhân ra ngoài nhóm.

## 13. Xử lý lỗi thường gặp

### Docker và môi trường

| Tình huống | Cách xử lý |
|---|---|
| Docker không chạy | Mở Docker Desktop, chờ Docker Engine khởi động, chạy `docker info`; khởi động lại Docker Desktop nếu cần |
| Không tìm thấy file `.env` | Kiểm tra đang ở đúng thư mục dự án và đã tạo `.env` từ `.env.example` |
| Không khởi chạy được Compose | Chạy `docker compose config`, `docker compose logs`, `docker compose ps`; kiểm tra biến môi trường, tên dịch vụ, cấu hình cổng |
| Thiếu `POSTGRES_PASSWORD` | Tạo `.env` từ `.env.example` và điền mật khẩu phát triển vào biến `POSTGRES_PASSWORD` |
| Cổng đã được sử dụng | Tìm ứng dụng khác đang dùng cổng. Đổi cổng host tương ứng trong `.env` (ví dụ `FRONTEND_PORT=3001`), sau đó chạy lại `docker compose up --build -d` |
| Dịch vụ chưa healthy hoặc không khởi động | Kiểm tra `docker compose ps` và `docker compose logs <service_name>`; chờ health check hoàn tất rồi xem log dịch vụ báo lỗi |
| Thay đổi mã nguồn nhưng ứng dụng chưa cập nhật | Build lại bằng `docker compose up --build -d` |
| Cần cập nhật mã nguồn mới nhất | `git checkout dev` rồi `git pull origin dev`. Nếu đang ở nhánh cá nhân, lưu hoặc commit thay đổi trước khi chuyển nhánh |

### Git và Jira

| Tình huống | Cách xử lý |
|---|---|
| Quên mã issue ở commit cuối, **chưa push** | `git commit --amend -m 'SEAT-12 feat: noi dung'` |
| Lỡ commit trực tiếp trên `dev`, chưa push | Giữ nguyên commit bằng cách tạo nhánh công việc từ vị trí hiện tại: `git switch -c feat/SEAT-12-ten`. Xác nhận bằng `git status` và `git log -1 --oneline`; không reset hoặc ghi đè nhánh. Sau đó báo nhóm trưởng để xử lý `dev` theo quy trình nhóm |
| Xung đột khi merge | Mở file có dấu `<<<<<<<`, giữ đoạn đúng, xóa các dấu, rồi `git add` và `git commit`. Không chắc thì hỏi người viết đoạn đó |
| Jira không hiện commit hoặc nhánh | Kiểm tra mã issue, email Git, repo đã được cấp quyền cho app GitHub for Atlassian |
| Thẻ không tự chuyển | Xem [mục 12.5](#125-tự-động-hóa-jira-và-github) |
| Commit sai email | Sửa `git config user.email` rồi commit mới. Commit cũ sai email có thể bỏ qua |
| Lỡ đẩy mật khẩu hoặc API key lên repo | Báo nhóm trưởng ngay và **đổi mật khẩu hoặc key lập tức**. Xóa file là chưa đủ vì lịch sử vẫn còn |

Khi lỗi thuộc một thành phần, xem README của thư mục tương ứng và thu thập log
bằng `docker compose logs <service_name>`. Tài liệu này chưa có một danh mục lỗi
đã xác minh chung cho CV/AI, Backend và Frontend; không tự suy diễn nguyên nhân
từ trạng thái container.

## 14. Kiểm tra README trên máy phát triển

Sau khi hoàn thành hướng dẫn, kiểm tra theo trình tự:

1. Clone repository trên máy phát triển.
2. Checkout và cập nhật nhánh `dev`.
3. Tạo `.env` từ `.env.example`.
4. Chạy `docker compose config`.
5. Chạy `docker compose up -d --build`.
6. Kiểm tra trạng thái bằng `docker compose ps`.
7. Kiểm tra log bằng `docker compose logs`.
8. Xác nhận các dịch vụ khởi động đúng và truy cập được tại các cổng đã công bố.
9. Kiểm tra chức năng đã triển khai và ghi nhận chức năng còn thiếu.
10. Cập nhật README nếu phát hiện bước nào không chính xác hoặc chưa đầy đủ.

**Trạng thái kiểm thử hướng dẫn:** Chưa xác nhận. Chỉ cập nhật thành "Đã kiểm tra" sau khi thực hiện thành công trên ít nhất một máy phát triển.

## 15. Lịch sử thay đổi

| Phiên bản | Ngày | Thay đổi | Người cập nhật |
|---|---|---|---|
| 1.0 | 26/10/2026 | Bản quy ước làm việc nhóm đầu tiên | [LD] |
| 1.1 | 28/10/2026 | Gộp README và quy ước Git/Jira thành một tài liệu; để trống các mục chưa có dữ kiện | **`** |
| 1.2 | 28/10/2026 | Bỏ phần cứng; chốt Phương án B (camera + YOLOv8n + ByteTrack) kèm Docker theo Project Charter; bổ sung đặt phòng, dashboard, chỉ tiêu | **`** |

## 16. Cập nhật database cho booking theo ca

Database đã khởi tạo trước đây không tự chạy lại các script trong
`database/init/`. Với volume hiện có, áp dụng theo thứ tự các migration mới
`028_fixed_booking_shifts.sql`, `029_booking_lifecycle_notifications.sql`,
rồi `030_booking_participant_constraint.sql`,
`031_first_booking_checkin_grace.sql` và
`032_first_booking_deadline_at_shift_start.sql` trên database đang chạy. Không dùng
`docker compose down -v` nếu cần giữ dữ liệu. Volume mới sẽ nhận các script
theo thứ tự từ đầu khi khởi tạo.

Các script bổ sung constraint chống trùng ca, trường hạn check-in/trả phòng,
bảng thông báo, sửa giới hạn số người và đặt hạn check-in lượt đầu tại giờ
bắt đầu ca. Sau migration, khởi động lại backend để dùng các endpoint
booking và notifications mới.
