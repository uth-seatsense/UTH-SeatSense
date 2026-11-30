# UTH-SeatSense

## Mục lục

1. [Giới thiệu dự án](#1-giới-thiệu-dự-án)
2. [Kiến trúc tổng quan](#2-kiến-trúc-tổng-quan)
3. [Cấu trúc repository](#3-cấu-trúc-repository)
4. [Yêu cầu môi trường](#yêu-cầu-môi-trường)
5. [Cài đặt Git và Docker Desktop](#cài-đặt-git-và-docker-desktop)
6. [Cài đặt nhanh](#cài-đặt-nhanh-15-phút)
7. [Kiểm tra hệ thống](#kiểm-tra-hệ-thống)
8. [Cổng truy cập](#cổng-truy-cập)
9. [⚠️ Quy tắc phát triển](#️-quy-tắc-phát-triển)
10. [Chạy Computer Vision](#chạy-computer-vision)
11. [Chạy kiểm thử](#chạy-kiểm-thử)
12. [Cấu trúc thư mục](#cấu-trúc-thư-mục)
13. [Dừng và khởi động lại](#dừng-và-khởi-động-lại)
14. [Xử lý lỗi thường gặp](#xử-lý-lỗi-thường-gặp)
15. [Quy ước và tài liệu dự án](#quy-ước-làm-việc-nhóm)
16. [Liên hệ và hỗ trợ](#liên-hệ-và-hỗ-trợ)

---

## 1. Giới thiệu dự án

**UTH-SeatSense** (đề tài D6) là hệ thống hỗ trợ theo dõi mật độ sử dụng phòng đọc và đặt phòng học nhóm tại Thư viện UTH. Hệ thống kết hợp xử lý hình ảnh, API, cơ sở dữ liệu và giao diện web.

Mục tiêu của dự án:

- Phát hiện và đếm người từ camera hoặc video bằng Computer Vision.
- Tiếp nhận, xử lý và lưu số liệu đếm.
- Hiển thị tình trạng chỗ ngồi gần thời gian thực.
- Hỗ trợ đặt phòng học nhóm, check-in QR và nhả phòng khi quá hạn theo phạm vi chức năng được triển khai.
- Cung cấp dữ liệu thống kê phục vụ dashboard.
- Chạy các thành phần bằng Docker Compose để thống nhất môi trường phát triển.

## 2. Kiến trúc tổng quan

| Thành phần | Vai trò | Công nghệ |
|---|---|---|
| CV/AI (`cv/`) | Nhận video, phát hiện/theo dõi người và cung cấp dịch vụ CV | Python, FastAPI, YOLO/ByteTrack theo cấu hình CV |
| Backend (`backend/`) | API nghiệp vụ và kết nối cơ sở dữ liệu | Python, FastAPI, SQLAlchemy |
| Database (`db`) | Lưu trữ dữ liệu hệ thống | PostgreSQL 16.6 |
| Frontend (`frontend/`) | Giao diện web và proxy API | React, Vite, TypeScript |
| Android (`android/`) | Ứng dụng native xem chỗ, đặt phòng và check-in QR | Kotlin, Jetpack Compose |
| Adminer (`adminer`) | Giao diện quản trị database cho phát triển | Adminer 4.8.1 |
| Orchestration | Xây dựng và kết nối các dịch vụ | Docker Compose |

Luồng dữ liệu dự kiến: CV xử lý hình ảnh tại chỗ và gửi dữ liệu đếm cho Backend; Backend lưu dữ liệu vào PostgreSQL; Frontend gọi API để hiển thị. Cấu hình dịch vụ hiện tại được định nghĩa trong [`docker-compose.yml`](docker-compose.yml).

```text
[Camera/video] -> CV -> số liệu đếm -> Backend -> PostgreSQL -> Frontend
```

Thiết kế hướng tới giảm dữ liệu hình ảnh truyền/lưu trữ và không nhận diện khuôn mặt hay danh tính. Khả năng camera, mô hình và từng chức năng cụ thể phụ thuộc cấu hình/runtime hiện có; xem [README CV](cv/README.md) và [README từng thành phần](#readme-từng-thành-phần).

## 3. Cấu trúc repository

```text
UTH-SeatSense/
├── cv/                 # Computer Vision service
├── backend/            # FastAPI backend
├── frontend/           # React + Vite frontend
├── android/            # Ứng dụng Android native (Kotlin/Compose)
├── database/init/      # SQL khởi tạo PostgreSQL
├── docs/               # Tài liệu dự án và kiến trúc
├── tests/              # Integration tests
├── docker-compose.yml  # Compose ở thư mục gốc
└── .env.example        # Mẫu cấu hình môi trường
```

Mỗi thành phần có README riêng với hướng dẫn chi tiết. Không commit `.env`, model riêng tư hoặc dữ liệu video có thể nhận diện người.

## Yêu cầu môi trường

Trước khi bắt đầu, đảm bảo máy đã cài:

- **Git** - [Tải tại đây](https://git-scm.com/downloads)
- **Docker Desktop** - [Tải tại đây](https://www.docker.com/products/docker-desktop/)
  - Windows: Chọn WSL 2 khi cài đặt
  - Mở Docker Desktop và đợi Engine khởi động
- **Android Studio, Android SDK Platform 35 và JDK 17** - chỉ cần nếu build
  ứng dụng Android; API 26 tối thiểu hiện là giả định tạm thời.

Kiểm tra cài đặt thành công:

```bash
git --version
docker --version
docker compose version
```

Nếu các lệnh trả về số phiên bản, môi trường đã sẵn sàng.

## Cài đặt Git và Docker Desktop

1. Tải Git phù hợp với hệ điều hành tại [git-scm.com/downloads](https://git-scm.com/downloads) và cài đặt theo hướng dẫn.
2. Mở Terminal hoặc PowerShell mới, kiểm tra:

```bash
git --version
```

### Cài Docker Desktop

1. Tải Docker Desktop tại [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) và cài đặt.
2. Trên Windows, chọn **Use WSL 2 instead of Hyper-V** nếu trình cài đặt hỏi. Nếu máy chưa có WSL 2, mở PowerShell với quyền Administrator, chạy `wsl --install`, rồi khởi động lại máy khi được yêu cầu.
3. Mở Docker Desktop, chờ Docker Engine khởi động. Kiểm tra trong PowerShell/Terminal:

```bash
docker --version
docker compose version
docker info
```

Nếu `docker info` trả thông tin Engine mà không báo lỗi kết nối, Docker đã sẵn sàng.

### Thiết lập thông tin Git

Thiết lập tên và email một lần trên mỗi máy. Dùng email gắn với tài khoản GitHub/Jira của bạn:

```bash
git config --global user.name "Ho Ten"
git config --global user.email "email-cua-ban@example.com"
```

Kiểm tra lại:

```bash
git config --global --get user.name
git config --global --get user.email
```

Để tham gia repository riêng của nhóm, tài khoản GitHub cần được cấp quyền truy cập. Không đưa mật khẩu, token hoặc khóa truy cập vào repository.

### Cấu hình nâng cao

Khi cần tra cứu đầy đủ các biến môi trường, cấu hình dịch vụ, và quy trình clone/cập nhật nhánh, xem [README cài đặt đầy đủ](docs/README-full.md).

---

## Cài đặt nhanh (15 phút)

### Bước 1: Clone repository

```bash
# Clone về máy
git clone https://github.com/uth-seatsense/UTH-SeatSense.git
cd UTH-SeatSense

# Chuyển sang nhánh dev
git checkout dev
git pull origin dev
```

### Bước 2: Tạo file cấu hình `.env`

**Windows PowerShell:**
```powershell
Copy-Item .env.example .env
```

**macOS/Linux:**
```bash
cp .env.example .env
```

**Chỉnh sửa `.env`:**

Mở file `.env` bằng editor và **thay đổi dòng này** (bắt buộc):

```bash
# Đổi từ:
POSTGRES_PASSWORD=replace-with-a-local-development-password

# Thành (ví dụ):
POSTGRES_PASSWORD=dev123456
```

Dùng mật khẩu đơn giản gồm chữ và số, không dấu. Đây chỉ là mật khẩu phát triển cục bộ.

> **Lưu ý:** Không đổi các giá trị khác trừ khi port bị conflict với ứng dụng khác đang chạy.

Để bật đăng nhập OTP cho ứng dụng Android, cấu hình thêm `ALLOWED_EMAIL_DOMAINS`,
`OTP_HASH_SECRET` ngẫu nhiên tối thiểu 32 ký tự và các biến `SMTP_*` trong `.env`.
Không commit khóa OTP, mật khẩu SMTP hoặc file `.env`. Nếu dùng PostgreSQL volume
đã tồn tại, hãy sao lưu và áp migration `009_add_email_otp_auth.sql` theo
[hướng dẫn Database](database/README.md); migration không tự chạy lại trên volume cũ.

### Bước 3: Khởi động hệ thống

```bash
docker compose up -d --build
```

Lần đầu chạy sẽ mất 3-5 phút để tải images và build. Chờ đến khi thấy:

```
✔ Container uth-seatsense-db-1       Healthy
✔ Container uth-seatsense-cv-1       Healthy  
✔ Container uth-seatsense-backend-1  Healthy
✔ Container uth-seatsense-frontend-1 Started
✔ Container uth-seatsense-adminer-1  Started
```

---

## Kiểm tra hệ thống

### Kiểm tra trạng thái containers

```bash
docker compose ps
```

Kết quả mong đợi:

```
NAME                      STATUS
uth-seatsense-db-1        Up (healthy)
uth-seatsense-cv-1        Up (healthy)
uth-seatsense-backend-1   Up (healthy)
uth-seatsense-frontend-1  Up
uth-seatsense-adminer-1   Up
```

### Kiểm tra health endpoints

```bash
# Backend health check (kết nối database)
curl http://localhost:8000/health/db

# CV service health check
curl http://localhost:8001/health
```

Nếu cả hai trả về status `200 OK`, hệ thống đã sẵn sàng.

### Xem logs

```bash
# Xem log tất cả services
docker compose logs -f

# Xem log một service cụ thể
docker compose logs -f backend
docker compose logs -f cv
docker compose logs -f frontend
```

Nhấn `Ctrl+C` để thoát.

---

## Cổng truy cập

Sau khi khởi động thành công, truy cập các địa chỉ sau:

| Thành phần | URL | Mô tả |
|-----------|-----|-------|
| **Frontend** | http://localhost:3000 | Giao diện web chính |
| **Backend API** | http://localhost:8000/docs | Swagger UI - tài liệu API |
| **CV Service** | http://localhost:8001 | Giao diện kiểm thử CV |
| **CV API Docs** | http://localhost:8001/docs | API tài liệu CV service |
| **Adminer** | http://localhost:8080 | Web UI quản lý PostgreSQL |

---

### Cấu hình và sử dụng OTP qua Gmail trường

OTP được gửi đến địa chỉ `@ut.edu.vn` người dùng nhập tại màn hình đăng nhập. Các biến `SMTP_USERNAME`, `SMTP_PASSWORD` và `SMTP_FROM_EMAIL` cấu hình **tài khoản gửi**; chúng không phải địa chỉ nhận OTP.

#### 1. Chuẩn bị tài khoản gửi

Dùng tài khoản Gmail/Google Workspace được phép gửi email bằng SMTP. Với tài khoản trường, hãy xác nhận với quản trị viên CNTT rằng SMTP được bật. Gmail dùng `smtp.gmail.com`, cổng `587` và STARTTLS; tài khoản Workspace có thể cần cấu hình riêng của trường ([hướng dẫn Gmail](https://support.google.com/mail/answer/7104828)).

#### 2. Tạo Google App Password

1. Đăng nhập tài khoản Gmail sẽ gửi OTP.
2. Bật **Xác minh 2 bước** trong Google Account → **Security** → **2-Step Verification**.
3. Mở trang [Google App Passwords](https://myaccount.google.com/apppasswords), xác minh tài khoản nếu được hỏi, rồi tạo App Password.
4. Lưu mật khẩu ứng dụng 16 ký tự; Google chỉ hiển thị để sao chép lúc tạo. Không dùng mật khẩu Gmail thông thường hay mã 6 số đang hiện trong Google Authenticator. [Hướng dẫn chính thức](https://support.google.com/accounts/answer/185833).

Nếu không có mục **App Passwords**, tài khoản có thể bị chính sách của trường hoặc Advanced Protection giới hạn. Hãy hỏi quản trị viên CNTT trường về quyền SMTP và phương thức gửi được phê duyệt. Không tắt bảo mật tài khoản để né giới hạn.

#### 3. Điền `.env`

Mở `.env` cục bộ, đặt địa chỉ gửi giống nhau ở `SMTP_USERNAME` và `SMTP_FROM_EMAIL`, rồi điền App Password vào `SMTP_PASSWORD`:

```env
ALLOWED_EMAIL_DOMAINS=ut.edu.vn
VITE_USE_MOCK=false
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_STARTTLS=true
SMTP_USERNAME=ten-tai-khoan@ut.edu.vn
SMTP_PASSWORD=GOOGLE_APP_PASSWORD_16_KY_TU
SMTP_FROM_EMAIL=ten-tai-khoan@ut.edu.vn
```

`SMTP_USERNAME` là tài khoản xác thực với Gmail; `SMTP_FROM_EMAIL` là địa chỉ người dùng nhìn thấy ở trường From và nên trùng tài khoản gửi. Người nhận OTP được lấy từ ô email trên trang đăng nhập. `OTP_HASH_SECRET` trong `.env` cũng phải là khóa ngẫu nhiên tối thiểu 32 ký tự.

#### 4. Khởi động lại và gửi thử

Sau khi lưu `.env`, khởi động lại backend để nạp cấu hình mới:

```powershell
docker compose up -d --force-recreate backend
docker compose logs --tail=50 backend
```

Mở `http://localhost:3000/login`, nhập email trường đang dùng được, chọn **Gửi mã OTP**, rồi kiểm tra Inbox và Spam. Mã có 6 chữ số, dùng một lần và hết hạn sau 5 phút. Không gửi App Password hoặc OTP vào Git/chat; `.env` không được commit.

#### Lỗi thường gặp

- `email_auth_unavailable`: thiếu `OTP_HASH_SECRET`, miền cho phép hoặc một trong các biến SMTP.
- `otp_delivery_failed` / Gmail `535`: kiểm tra App Password, địa chỉ tài khoản gửi và quyền SMTP; không thay bằng mật khẩu đăng nhập Gmail.
- Gmail nhận thư nhưng không thấy trong Inbox: kiểm tra Spam và xác nhận tài khoản trường cho phép gửi/relay SMTP.
- Thư bị từ chối theo chính sách Workspace hoặc không có App Password: nhờ quản trị viên trường cấp cấu hình SMTP/relay được phép. Mã lỗi SMTP của Gmail có thể tra tại [trang hỗ trợ Gmail](https://support.google.com/mail/answer/3726730).

### Tài khoản thủ thư để thử check-in thủ công (local)

Repository có seed account **`librarian-test@ut.edu.vn`** với role `librarian`. Account này dùng OTP local cố định **`123456`**, không cần hộp thư thật. Ngoại lệ chỉ được AuthService chấp nhận khi `APP_ENV=development`, email đúng account test, và user đang active với role `librarian`.

1. Đảm bảo `.env` local cho phép miền `ut.edu.vn` và có `OTP_HASH_SECRET` dài tối thiểu 32 ký tự. Đặt các giá trị local sau; không commit `.env`:

   ```env
   APP_ENV=development
   DEV_TEST_OTP=123456
   DEV_TEST_LIBRARIAN_EMAIL=librarian-test@ut.edu.vn
   ```

2. Khởi động PostgreSQL và áp dụng schema/seed account (có thể chạy lại an toàn):

   ```powershell
   docker compose up -d db
   docker compose cp database/init/009_add_checkin_verifier.sql db:/tmp/009_add_checkin_verifier.sql
   docker compose exec db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/009_add_checkin_verifier.sql'
   docker compose cp database/seeds/003_librarian_checkin_test_account.sql db:/tmp/003_librarian_checkin_test_account.sql
   docker compose exec db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/003_librarian_checkin_test_account.sql'
   docker compose up -d --build backend frontend
   ```

3. Mở `http://localhost:3000/login`, đăng nhập `librarian-test@ut.edu.vn` với OTP `123456`. Chọn **Check-in thủ thư** trên sidebar hoặc mở `http://localhost:3000/librarian/checkin`. Nhập ID booking (số `#` trong lịch đặt sinh viên) và mã check-in; có thể dán cả nội dung QR JSON.

Mặc định `APP_ENV=production` và không có `DEV_TEST_OTP`; không bật ngoại lệ này trên production.

### Build ứng dụng Android

Với Android SDK Platform 35 đã cài, chạy từ thư mục gốc:

```powershell
.\android\gradlew.bat testDebugUnitTest assembleDebug
```

Emulator mặc định dùng `http://10.0.2.2:8000/api/v1/`. Cấu hình URL cho thiết bị
thật bằng `-PseatsenseApiBaseUrl=http://<DIA_CHI_MAY>:8000/api/v1/`. Chỉ bản debug
cho phép HTTP; bản phát hành cần HTTPS. Xem [hướng dẫn Android](android/README.md).

### Đăng nhập Adminer (quản lý database)

Mở http://localhost:8080 và điền:

- **System:** PostgreSQL
- **Server:** db
- **Username:** seatsense (hoặc giá trị `POSTGRES_USER` trong `.env`)
- **Password:** mật khẩu bạn đã đặt trong `.env`
- **Database:** seatsense (hoặc giá trị `POSTGRES_DB`)

---

## ⚠️ Quy tắc phát triển

### 🚨 BẮT BUỘC: Docker Only - Port 3000

**TẤT CẢ THÀNH VIÊN TEAM PHẢI TUÂN THỦ:**

```bash
# ✅ ĐÚNG - Chạy trên Docker
docker-compose up -d

# ❌ SAI - Không chạy local
npm run dev
```

**Quy tắc:**
- ✅ **BẮT BUỘC** chạy frontend trên Docker port 3000
- ✅ **BẮT BUỘC** sử dụng `docker-compose` để khởi động
- ❌ **CẤM** chạy `npm run dev` local (port 5173)
- ❌ **CẤM** sử dụng bất kỳ port nào khác 3000

**Lý do:**
- Đảm bảo môi trường đồng nhất cho toàn team
- Backend, Database, CV service đã tích hợp sẵn
- Tránh lỗi "works on my machine"
- Code được mount real-time vào container

### Workflow Phát Triển Hàng Ngày

```bash
# 1. Khởi động containers (một lần mỗi ngày)
docker-compose up -d

# 2. Mở editor và sửa code
# (VSCode, IntelliJ, bất kỳ editor nào)

# 3. Sau khi sửa code, restart container frontend
docker-compose restart frontend

# 4. Refresh browser (F5) để xem thay đổi
# → Container restart chỉ mất ~3 giây

# 5. Lặp lại bước 2-4
```

### Quick Scripts

```bash
# Windows
.\start-dev.bat

# Linux/Mac
./start-dev.sh
```

### Khi Nào Cần Rebuild?

```bash
# Thêm package mới trong package.json
docker-compose build frontend
docker-compose up -d frontend

# Thay đổi .env hoặc Dockerfile
docker-compose up --build

# Reset toàn bộ (khi gặp vấn đề)
docker-compose down
docker-compose up --build
```

### Tài Liệu Chi Tiết

📖 **Xem hướng dẫn đầy đủ:**
- **[DEVELOPMENT.md](DEVELOPMENT.md)** - Hướng dẫn phát triển chi tiết với troubleshooting
- **[frontend/.dev-rules.md](frontend/.dev-rules.md)** - Quick reference ngắn gọn

---

## Chạy Computer Vision

1. Mở http://localhost:8080
2. Điền thông tin (lấy từ file `.env`):
   - **System:** PostgreSQL
   - **Server:** `db`
   - **Username:** `seatsense` (hoặc giá trị `POSTGRES_USER`)
   - **Password:** Mật khẩu bạn đã đặt trong `POSTGRES_PASSWORD`
   - **Database:** `seatsense` (hoặc giá trị `POSTGRES_DB`)

---

## Chạy Computer Vision

Dịch vụ CV có **hai chế độ chạy**:

### Chế độ 1: Trong Docker với video mẫu (mặc định)

CV service đã chạy trong Docker khi bạn `docker compose up`.

- Truy cập: http://localhost:8001
- Upload video để kiểm thử
- Chọn "Uploaded File" → chọn video → "Start Test"

**Không hỗ trợ webcam trong Docker.**

### Chế độ 2: Ngoài Docker với camera thật

Để dùng camera laptop hoặc camera USB:

**1. Dừng CV container:**
```bash
docker compose stop cv
```

**2. Tải model (chỉ lần đầu):**
- Tải `best.pt` từ [Google Drive](https://drive.google.com/drive/folders/1q9-reDJxYw5hAdOfVUG4kNONaYuXL7j0)
- Đặt vào thư mục: `cv/models/best.pt`

**3. Cài môi trường Python:**

**Windows:**
```powershell
cd cv
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**macOS/Linux:**
```bash
cd cv
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

**4. Khởi động CV service:**

**Windows:**
```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001
```

**macOS/Linux:**
```bash
python -m uvicorn main:app --host 127.0.0.1 --port 8001
```

**5. Truy cập và dùng camera:**
- Mở: http://127.0.0.1:8001
- Chọn "USB Webcam" → "Start Test" → cho phép camera trong browser

**Lưu ý:** 
- Backend vẫn chạy trong Docker và sẽ không kết nối được CV khi CV chạy ngoài Docker
- Để Backend kết nối CV ngoài Docker, sửa `CV_SERVICE_URL` thành `http://host.docker.internal:8001`

### CLI - Xử lý video offline (không cần API)

```powershell
cd cv
.\.venv\Scripts\python.exe run_video.py --video videos/sample.mp4 --annotate
```

Kết quả xuất ra thư mục `cv/outputs/`.

Chi tiết xem [cv/README.md](cv/README.md).

---

## Chạy kiểm thử

### Backend Tests

```bash
# Từ thư mục gốc
docker compose exec backend pytest

# Hoặc chạy trực tiếp trên máy
cd backend
python -m pytest
```

### CV Tests

```bash
# Cần tải model trước (xem phần "Chạy Computer Vision")
cd cv

# Windows
.\.venv\Scripts\python.exe -m pytest tests/

# macOS/Linux  
python -m pytest tests/
```

Chi tiết kiểm thử xem:
- [cv/tests/PHASE1_RESULTS.md](cv/tests/PHASE1_RESULTS.md)
- [cv/tests/PHASE3_RESULTS.md](cv/tests/PHASE3_RESULTS.md)

### Frontend Tests

```bash
cd frontend
npm test
```

---

## Cấu trúc thư mục

```
UTH-SeatSense/
├── cv/                     # Computer Vision - YOLOv8n + ByteTrack
│   ├── main.py            # CV API service (FastAPI)
│   ├── run_video.py       # CLI xử lý video offline
│   ├── app/               # Detection, tracking, counting logic
│   ├── models/            # Model files (best.pt) - KHÔNG trong Git
│   ├── videos/            # Video mẫu để test - KHÔNG trong Git
│   ├── tests/             # Unit tests và integration tests
│   └── README.md          # Hướng dẫn chi tiết CV
│
├── backend/               # FastAPI Backend
│   ├── main.py           # Entry point
│   ├── app/              
│   │   ├── api/          # REST API endpoints
│   │   ├── models/       # SQLAlchemy ORM models
│   │   ├── schemas/      # Pydantic schemas
│   │   ├── services/     # Business logic
│   │   └── db/           # Database connection
│   ├── tests/            # Backend tests
│   └── README.md         # Hướng dẫn chi tiết Backend
│
├── frontend/             # React + Vite Frontend
│   ├── src/
│   │   ├── components/   # React components
│   │   ├── pages/        # Page components
│   │   ├── services/     # API client
│   │   └── App.tsx       # Main app
│   ├── tests/            # Frontend tests
│   └── README.md         # Hướng dẫn chi tiết Frontend
│
├── android/              # Ứng dụng Kotlin/Jetpack Compose
│   ├── app/src/main/     # Màn hình, API client và TokenStore
│   └── README.md         # Hướng dẫn build và cấu hình Android
│
├── database/             # Database scripts
│   └── init/             # Init SQL scripts (chạy khi tạo DB lần đầu)
│
├── docs/                 # Tài liệu dự án
│   ├── architecture/     # Kiến trúc, deployment, ADR
│   │   ├── deployment-diagram.md
│   │   └── cv-data-contract.md
│   ├── README-full.md    # README phiên bản đầy đủ (quy ước Git/Jira chi tiết)
│   └── README.md
│
├── tests/                # Integration tests (cross-service)
│
├── docker-compose.yml    # Cấu hình Docker Compose
├── .env.example          # Mẫu file cấu hình (có chú thích)
├── .env                  # File cấu hình thực tế - KHÔNG commit
├── .gitignore            # Loại trừ .env, models, videos khỏi Git
└── README.md             # File này
```

### Quy tắc quan trọng

- Mỗi thư mục con có `README.md` riêng với hướng dẫn chi tiết
- **KHÔNG commit** các file sau:
  - `.env` (chứa mật khẩu)
  - `cv/models/*.pt` (model lớn, lưu trên Google Drive)
  - `cv/videos/*.mp4` (video mẫu có thể chứa người thật)
  - `__pycache__/`, `node_modules/`, `.venv/`

---

## Dừng và khởi động lại

### Dừng hệ thống (giữ dữ liệu)

```bash
docker compose down
```

Lệnh này dừng và xóa containers, nhưng **GIỮ volume `postgres_data`**.

**TC-12 compliant:** Dữ liệu PostgreSQL vẫn còn khi khởi động lại.

### Khởi động lại

```bash
docker compose up -d
```

Dữ liệu database từ lần chạy trước vẫn còn nguyên.

### Reset toàn bộ (XÓA dữ liệu)

```bash
# Dừng và xóa containers + volumes
docker compose down -v

# Khởi động lại với database trống
docker compose up -d --build
```

> **Cảnh báo:** `-v` xóa toàn bộ dữ liệu PostgreSQL. Chỉ dùng khi muốn reset hệ thống.

### Rebuild sau khi sửa code

```bash
# Rebuild tất cả
docker compose up -d --build

# Rebuild một service
docker compose up -d --build backend
```

### Xem resource usage

```bash
docker compose stats
```

---

## Xử lý lỗi thường gặp

### Lỗi: Port đã được sử dụng

```
Error: bind: address already in use
```

**Giải pháp:**
1. Tìm ứng dụng đang dùng port:
   ```bash
   # Windows
   netstat -ano | findstr :8000
   
   # macOS/Linux
   lsof -i :8000
   ```

2. Đổi port trong `.env`:
   ```bash
   BACKEND_PORT=8001
   ```

3. Restart:
   ```bash
   docker compose up -d --build
   ```

### Lỗi: Thiếu POSTGRES_PASSWORD

```
Error: Set POSTGRES_PASSWORD in .env
```

**Giải pháp:**
1. Kiểm tra file `.env` tồn tại:
   ```bash
   ls -la .env
   ```

2. Nếu chưa có, tạo từ `.env.example`:
   ```bash
   cp .env.example .env
   ```

3. Mở `.env` và điền `POSTGRES_PASSWORD=dev123456`

### Lỗi: Service không healthy

```bash
# Xem log để tìm lỗi
docker compose logs db
docker compose logs backend
docker compose logs cv

# Restart service
docker compose restart backend
```

Nếu `cv` thoát ngay khi khởi động hoặc báo `dependency cv failed to start`,
xem `docker compose logs cv` để tìm exception đầu tiên. Sau khi sửa code CV,
build và khởi động lại dịch vụ để cập nhật image:

```bash
docker compose up -d --build cv
docker compose ps
docker compose logs --tail 50 cv
```

Chỉ khởi động lại `backend` sau khi CV đã `Up (healthy)`, vì Backend khai báo
CV là dependency healthcheck.

### Lỗi: Cannot connect to Docker daemon

**Giải pháp:**
1. Mở Docker Desktop
2. Đợi Engine khởi động (icon Docker trên taskbar không còn loading)
3. Chạy lại `docker compose up -d`

### Lỗi: Camera không hoạt động trong Docker

**Nguyên nhân:** Docker container không truy cập được webcam.

**Giải pháp:** Chạy CV ngoài Docker (xem phần [Chạy Computer Vision](#chạy-computer-vision)).

### Database connection refused

```bash
# Kiểm tra db container
docker compose ps db

# Restart db
docker compose restart db

# Kiểm tra kết nối từ backend
docker compose exec backend python -c "import psycopg2; print('OK')"
```

---

## Quy ước làm việc nhóm

### 1. Quy tắc nhánh (Branching Strategy)

- **`main`** - Bản ổn định, production-ready (cấm push trực tiếp)
- **`dev`** - Nhánh phát triển chính, tích hợp code (cấm push trực tiếp)
- **`docs/SEAT-X-ten-ngan`** - Nhánh cho tài liệu
- **`feat/SEAT-X-ten-ngan`** - Nhánh cho tính năng mới
- **`fix/SEAT-X-ten-ngan`** - Nhánh cho sửa lỗi

**Ví dụ tên nhánh:**
```bash
docs/SEAT-40-API-contract
feat/SEAT-35-booking-endpoint
fix/SEAT-42-count-accuracy
```

### 2. Quy tắc Commit

**Format:** `SEAT-X loại: nội dung ngắn gọn`

**Các loại commit:**
- `docs:` - Thay đổi tài liệu
- `feat:` - Tính năng mới
- `fix:` - Sửa lỗi
- `refactor:` - Cải tiến code không thay đổi chức năng
- `test:` - Thêm hoặc sửa tests
- `chore:` - Cập nhật build, dependencies

**Ví dụ:**
```bash
SEAT-40 docs: thêm endpoint bookings vào API contract
SEAT-35 feat: implement POST /api/bookings
SEAT-42 fix: sửa lỗi đếm trùng trong tracking
```

### 3. Quy tắc Pull Request

**Yêu cầu bắt buộc:**
-  Mô tả rõ ràng những gì đã thay đổi
-  Hướng dẫn cách chạy thử/kiểm tra
-  Ít nhất 1 reviewer phê duyệt
-  Tài liệu cần Uyên review và duyệt
-  Tất cả CI checks pass
-  Merge bằng "Squash and merge"

**PR template tự động:** Hệ thống sẽ load template từ `.github/pull_request_template.md`

**Target branch:**
- Tất cả PR merge vào `dev` trước
- Từ `dev` → `main` chỉ sau khi Sprint Review

### 4. Quy trình Jira

**Workflow:** `To Do → In Progress → In Review → Done`

**Cấu trúc công việc:**
- **Epic** - Nhóm các task liên quan (VD: "Booking System", "CV Integration")
- **Task** - Đơn vị công việc cụ thể với mã SEAT-X

**Nhãn (Labels):**
- `docs` - Tài liệu
- `backend` - Backend API
- `frontend` - Frontend web
- `cv` - Computer Vision
- `native` - Mobile native (nếu có)

**Chuyển trạng thái:**
1. **To Do** → **In Progress**: Khi bắt đầu làm, tạo nhánh
2. **In Progress** → **In Review**: Khi tạo Pull Request
3. **In Review** → **Done**: Khi PR được merge vào `dev`

**Definition of Done (theo Charter):**
- Code hoàn thành và đúng yêu cầu
- Tests pass (unit + integration nếu có)
- Code được review và approve
- Tài liệu được cập nhật (API docs, README)
- PR được merge vào `dev`

### 5. Tài liệu và Biên bản

**Các mẫu chuẩn:**
-  Mẫu biên bản họp nhóm
-  Mẫu biên bản Sprint Planning (tham khảo biên bản ngày 6/11)

Xem chi tiết trong [docs/](docs/)

### 6. Tiêu chí hoàn thành Sprint

**Sprint được coi là hoàn thành khi:**
-  Tất cả thành viên nhóm đồng ý
-  Pull Request đầu tiên của sprint tuân thủ đúng quy ước
-  Definition of Done đạt cho tất cả tasks trong Sprint Goal
-  Sprint Review được tổ chức và ghi nhận

### 7. KHÔNG commit các file sau

-  File `.env` (chứa password và secrets)
-  Video/ảnh có người dùng thật
-  Model files (`*.pt`, `*.pth`)
-  API keys, tokens, credentials
-  `__pycache__/`, `node_modules/`, `.venv/`
-  IDE configs (`.vscode/`, `.idea/`) - trừ shared settings

**Quy ước đầy đủ (Git, Jira, Sprint):** Xem [docs/README-full.md](docs/README-full.md)

---

## Tài liệu chi tiết

### Kiến trúc và thiết kế

- [docs/architecture/deployment-diagram.md](docs/architecture/deployment-diagram.md) - Sơ đồ triển khai Docker
- [docs/architecture/cv-data-contract.md](docs/architecture/cv-data-contract.md) - Hợp đồng dữ liệu CV → Backend
- [docs/decisions.md](docs/decisions.md) - Các quyết định kiến trúc (ADR)

### README từng thành phần

- [cv/README.md](cv/README.md) - Computer Vision service
- [backend/README.md](backend/README.md) - Backend API
- [frontend/README.md](frontend/README.md) - Frontend web
- [android/README.md](android/README.md) - Ứng dụng Android native
- [database/README.md](database/README.md) - Database schema

### Quy ước và quy trình

- [docs/README-full.md](docs/README-full.md) - Quy ước Git/Jira, Sprint, Review, Checklist đầy đủ

### Kiểm thử

- [cv/tests/PHASE1_RESULTS.md](cv/tests/PHASE1_RESULTS.md) - Kết quả test CV giai đoạn 1
- [cv/tests/PHASE3_RESULTS.md](cv/tests/PHASE3_RESULTS.md) - Kết quả test CV giai đoạn 3
- [tests/README.md](tests/README.md) - Integration tests

---

## Liên hệ và hỗ trợ

- **GitHub:** https://github.com/uth-seatsense/UTH-SeatSense
- **Jira:** Liên hệ nhóm trưởng để được mời vào workspace

### Báo lỗi hoặc đề xuất

Tạo issue trên GitHub hoặc Jira task với:
- Mô tả vấn đề
- Các bước tái hiện
- Logs liên quan (`docker compose logs`)
- Screenshots nếu có

---

**Cập nhật lần cuối:** 2026-11-15
**Phiên bản README:** 2.0 (Streamlined for quick start)
