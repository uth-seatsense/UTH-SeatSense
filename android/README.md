# Android — Ứng dụng UTH SeatSense

Ứng dụng Android gốc viết bằng **Kotlin + Jetpack Compose**, dùng chung API Backend (`FastAPI`) với giao diện web để đăng nhập OTP, lưu phiên đăng nhập an toàn (AES-GCM qua Android Keystore), xem tình trạng chỗ trống theo thời gian thực, đặt phòng chuyên đề theo lịch bận thật và check-in bằng QR.

## 1. Cấu trúc chính (SEAT-78 → SEAT-92)

| Thành phần | Task Jira | Vai trò |
|---|---|---|
| `app/build.gradle.kts` | SEAT-78 | Cấu hình Android SDK 35 (`minSdk = 26`), Compose, ZXing QR, OkHttp và `BuildConfig.API_BASE_URL` |
| `data/ApiClient.kt` | SEAT-78..81, SEAT-92 | Gọi REST API dùng chung với Web (`auth/*`, `dashboard/me`, `rooms/{id}/availability` qua `availability(roomId, date)`, `occupancy/*` đọc `data_status`, `crowd_level`, `available_seats`, `over_capacity` kèm tương thích ngược trường cũ trong 1 sprint, `bookings/*`, `check-in/*`), chuẩn hóa thông báo lỗi tiếng Việt (`401`/`409`/`422`) |
| `data/TokenStore.kt` | SEAT-78 | Lưu access token mã hóa AES-256-GCM bằng `AndroidKeyStore` |
| `ui/LoginScreen.kt` | SEAT-78 | Đăng nhập OTP 2 bước theo Figma (đếm ngược OTP 5 phút, gửi lại sau 60s) |
| `ui/HomeScreen.kt`, `ui/SeatSenseTheme.kt`, `data/MobileMockData.kt` | SEAT-79, SEAT-92 | Theo dõi mật độ chỗ trống CS1/CS3 cập nhật mỗi 3 giây (`fresh`, `stale`, `offline`, `insufficient`), không hiển thị số cũ/mất kết nối như số liệu chính thức, hiển thị `over_capacity` = `0` chỗ kèm nhãn **Quá tải** |
| `ui/BookingScreen.kt`, `ui/MyBookingsScreen.kt`, `ui/ProfileScreen.kt` | SEAT-80, SEAT-92 | Hiển thị và vô hiệu hóa khung giờ bận (`busy_slots`, không cộng đệm 15 phút), quy định 6 – sức chứa phòng sinh viên, hủy đặt phòng trước hạn check-in, chỉnh sửa hồ sơ & cài đặt thông báo |
| `ui/SeatSenseApp.kt`, `MainActivity.kt`, `AndroidManifest.xml` | SEAT-81, SEAT-92 | Quét mã QR check-in qua camera (`ScanContract`), tự động xóa token & quay về đăng nhập khi phiên hết hạn (`401 unauthorized`), giữ màn hình để báo lỗi khi mã QR sai/hết hạn (`401 invalid_qr_token`, `checkin_token_expired`) |
| `app/src/test/...` | SEAT-78..81, SEAT-92 | Unit test `ApiClientTest` (`availability`, `occupancy` 4 trạng thái + tương thích ngược, lỗi `409`/`422`/`401`) và `SeatSenseFormattersTest` |

## 2. Yêu cầu môi trường

- **Android Studio** (AGP 9.5.3 / Kotlin 2.2.10 / Gradle 9.6.0).
- **JDK 17**.
- **Android SDK Platform 35** (Build-Tools tương ứng).
- Thiết bị thật hoặc máy ảo chạy **Android 8.0 (API 26)** trở lên.

## 3. Cấu hình Backend chạy trong Docker

Trước khi thử đăng nhập và QR check-in trên Android, đảm bảo hệ thống Backend + PostgreSQL đang chạy (`docker compose up -d`) và file `.env` ở thư mục gốc đã cấu hình:

1. `ALLOWED_EMAIL_DOMAINS=ut.edu.vn` (hoặc tên miền thử nghiệm phù hợp).
2. `OTP_HASH_SECRET` là chuỗi ngẫu nhiên tối thiểu 32 ký tự.
3. `CHECKIN_QR_SECRET` là chuỗi ngẫu nhiên tối thiểu 32 ký tự (bắt buộc để phát hành và xác minh mã QR check-in).
4. Cấu hình biến `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` (Google App Password 16 ký tự).
5. Khởi động lại backend nếu vừa sửa `.env`:

```powershell
docker compose up -d --no-deps --build backend
```

> **Lưu ý mạng trên Windows khi test bằng điện thoại thật:** Máy tính chạy Docker và điện thoại phải cùng mạng Wi-Fi, đồng thời mở inbound port `8000` trên Windows Firewall để điện thoại gọi được tới `http://<IP_MAY_TINH>:8000/api/v1/`.

## 4. Địa chỉ Backend & Cách lấy token thử nghiệm

### Địa chỉ Backend (API Base URL)
Ứng dụng đọc địa chỉ máy chủ mặc định vào `BuildConfig.API_BASE_URL` theo thứ tự ưu tiên:
1. Gradle property `-PseatsenseApiBaseUrl=...` lúc build
2. Khóa `seatsense.api.base.url=...` trong `android/local.properties`
3. Biến môi trường `SEATSENSE_API_BASE_URL`
4. Mặc định cho toàn bộ thiết bị (Cloud API dùng chung với Web): `https://uth-seatsense-api.onrender.com/api/v1/`

Ngoài ra, trên màn hình đăng nhập (nút tròn góc trên bên phải) hoặc trong tab **Cá nhân**, người dùng có thể bấm nút chọn nhanh giữa **Cloud (Render)** và **Docker máy ảo (`http://10.0.2.2:8000/api/v1/`)**, hoặc nhập IP Wi-Fi LAN cho điện thoại thật mà không cần build lại APK.

> Chỉ bản `debug` bật `usesCleartextTraffic="true"` để gọi HTTP nội bộ; bản phát hành (`release`) yêu cầu HTTPS.

### Cách lấy token thử nghiệm (OTP / Bearer Token)
- **Trên ứng dụng Android (luồng chuẩn):** Nhập email `@ut.edu.vn` → bấm **Gửi mã OTP** → lấy mã 6 chữ số từ hộp thư Gmail đã cấu hình SMTP → bấm **Xác nhận đăng nhập**. Token tự động được mã hóa lưu vào `TokenStore`.
- **Gọi API trực tiếp để lấy Bearer token kiểm thử bằng Swagger/curl:**
  1. Gửi yêu cầu OTP:
     ```powershell
     curl.exe -X POST http://127.0.0.1:8000/api/v1/auth/register -H "Content-Type: application/json" -d "{\"email\":\"mssv@ut.edu.vn\"}"
     ```
  2. Lấy mã 6 chữ số từ email rồi đổi lấy `access_token`:
     ```powershell
     curl.exe -X POST http://127.0.0.1:8000/api/v1/auth/login -H "Content-Type: application/json" -d "{\"email\":\"mssv@ut.edu.vn\",\"otp\":\"123456\"}"
     ```
  3. Kiểm tra token hoạt động:
     ```powershell
     curl.exe http://127.0.0.1:8000/api/v1/auth/me -H "Authorization: Bearer <ACCESS_TOKEN>"
     ```
  *(Trong môi trường local `APP_ENV=development`, tài khoản thủ thư `librarian-test@ut.edu.vn` có thể dùng `DEV_TEST_OTP` nếu được cấu hình trong `.env`; không bật `APP_ENV=development` ở production).*

## 5. Cách xuất APK và chạy unit test

### Cách A: Tải APK build tự động từ GitHub Actions (không cần cài Android Studio)
1. Mở tab **Actions** trên repo GitHub → chọn workflow **Android Build & Test**.
2. Chọn lần chạy mới nhất của nhánh làm việc (hoặc bấm **Run workflow** nếu muốn truyền sẵn `-PseatsenseApiBaseUrl` / `api_base_url`).
3. Cuộn xuống mục **Artifacts** và tải `seatsense-debug-apk` → giải nén lấy `app-debug.apk`.
4. Khi mở app trên điện thoại thật cùng Wi-Fi với máy chạy Docker, bấm nút tròn ở góc trên bên phải màn hình đăng nhập để đổi `API Base URL` sang `http://<IP_MAY_TINH>:8000/api/v1/`.

### Cách B: Xuất APK & chạy test trực tiếp bằng dòng lệnh / Android Studio
Mở terminal tại thư mục gốc repository (`UTH-SeatSense/`):

```powershell
# Chạy toàn bộ unit test + lint + xuất file APK debug mặc định cho Emulator (10.0.2.2)
.\android\gradlew.bat testDebugUnitTest lintDebug assembleDebug --no-daemon

# Xuất APK trỏ sẵn về IP máy tính Windows trong mạng Wi-Fi cho điện thoại thật (ví dụ 192.168.1.25)
.\android\gradlew.bat assembleDebug "-PseatsenseApiBaseUrl=http://192.168.1.25:8000/api/v1/" --no-daemon
```

File APK sau khi xuất nằm tại:
```text
android/app/build/outputs/apk/debug/app-debug.apk
```

*(Hoặc mở thư mục `android/` trong **Android Studio**, đợi Gradle sync xong rồi chọn **Build → Build Bundle(s) / APK(s) → Build APK(s)**).*

## 6. Chạy & cài đặt trên Máy ảo và Điện thoại thật

### Trên Máy ảo Android Emulator (AVD)
1. Mở Android Studio → **Device Manager** → khởi động AVD (khuyến nghị Pixel / Medium Phone API 34+, `10.0.2.2` tự trỏ về `127.0.0.1:8000` trên Windows).
2. Bấm **Run (`app`)** trong Android Studio hoặc cài APK qua `adb install -r android\app\build\outputs\apk\debug\app-debug.apk`.
3. Lưu ý: Trên máy ảo có thể test đặt phòng, khung giờ bận, `409`/`422`/`401` và 4 trạng thái mật độ; để quét QR bằng camera vật lý rõ nét nhất nên dùng **điện thoại thật**.

### Trên Điện thoại thật (cùng Wi-Fi)
1. Kiểm tra IP LAN Windows bằng `ipconfig` (ví dụ `192.168.1.25`) và mở port `8000` trên Firewall.
2. Cài `app-debug.apk` (copy file APK qua USB/Drive hoặc `adb install -r android\app\build\outputs\apk\debug\app-debug.apk` khi đã bật **USB Debugging**).
3. Đổi **API Base URL** ngay trên màn hình Đăng nhập thành `http://<IP_MAY_TINH>:8000/api/v1/`.

## 7. Checklist kiểm thử xác nhận (SEAT-78 → SEAT-92)
1. **Đăng nhập & xử lý `401` (SEAT-78, SEAT-92):**
   - Nhập email `@ut.edu.vn`, xác nhận OTP 6 số, kiểm tra giữ phiên sau khi mở lại app.
   - Khi session bị thu hồi/hết hạn ở Backend (`401 unauthorized`), mọi màn hình (Trang chủ, Đặt phòng, Lịch đặt, Hồ sơ) đều xóa token cục bộ và đưa về màn hình Đăng nhập kèm thông báo tiếng Việt.
2. **Xem chỗ trống 4 trạng thái & đồng bộ ≤ 5 giây (SEAT-79, SEAT-92):**
   - Mở song song Web (`http://127.0.0.1:3000`) và Android trên **CS1** / **CS3**; kiểm tra số liệu khớp Web và tự cập nhật trong vòng 3–5 giây khi CV đếm thêm.
   - Kiểm tra 4 trạng thái `data_status`:
     - `fresh`: hiển thị đúng số người, `available_seats`, mức độ đông (`crowd_level`).
     - `over_capacity = true`: hiển thị chỗ trống `0` kèm nhãn **Quá tải**.
     - `stale` (> 10s mặc định trong `config.py`/`docker-compose.yml`, có thể ghi đè qua `OCCUPANCY_STALE_SECONDS`): hiển thị cảnh báo **Dữ liệu cũ**, không hiển thị số liệu cũ như số chính thức (`—`).
     - `offline` (> 30s mặc định trong `config.py`/`docker-compose.yml`, có thể ghi đè qua `DEVICE_OFFLINE_SECONDS`, hoặc device offline): hiển thị **Camera mất kết nối** (`—`), không hiện số chính thức.
     - `insufficient` (chưa mở phiên/chưa chốt sức chứa như `PCD2`): hiển thị **Chưa có dữ liệu** (`—`).
3. **Đặt phòng & khung giờ bận thật (SEAT-80, SEAT-92):**
   - Chọn phòng chuyên đề (`PCD1` hoặc `PCD2`), thấy số lượng thành viên tối thiểu **6** (`6 – sức chứa phòng`), kiểm tra khung giờ bận từ `GET /api/v1/rooms/{id}/availability` hiển thị rõ và bị vô hiệu hóa (`Đã bận` / `Bạn đã đặt`).
   - Đặt phòng thành công (`201`) → mở lại phòng/ngày đó thấy khung giờ vừa đặt chuyển sang **Đã bận** / **Bạn đã đặt** (các ca cố định 2 giờ liền kề nhau không cộng đệm 15 phút).
   - Thử đặt trùng khung giờ bằng tài khoản khác hoặc gửi payload trùng → hiển thị thông báo tiếng Việt từ HTTP `409`/`422`.
4. **Luồng QR & Mã check-in thủ công (SEAT-81, SEAT-82, SEAT-92):**
   - Tại tab **Lịch đặt**, bấm **Cấp mã QR** (`POST /api/v1/bookings/{id}/check-in-token`) → màn hình hiển thị cả **mã QR** lẫn **ID lượt đặt** + **Mã xác nhận nhận phòng** thật (`v1...`) kèm nút **Sao chép mã check-in** (dùng để gửi thủ thư xác minh tại `/librarian/checkin`, thay thế PIN mẫu cũ).
   - Dùng **Quét QR** (`POST /api/v1/check-in`) quét từ màn hình khác / ảnh QR đã lưu → xác nhận trạng thái chuyển sang **Đã check-in**.
   - Kiểm tra đủ 3 ca lỗi: quét **mã QR sai** (`401 invalid_qr_token`), **mã đã hết hạn** (`401 checkin_token_expired`), và **quét lại mã đã dùng** (`409 checkin_already_used`) đều hiển thị thông báo tiếng Việt rõ ràng mà không văng khỏi phiên đăng nhập.
