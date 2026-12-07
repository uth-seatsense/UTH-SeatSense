# SEAT-74 — Kiểm thử tích hợp Sprint 5

Ngày chạy: **05/12/2026**, múi giờ Asia/Ho_Chi_Minh. Người phụ trách:
**Lê Văn Trí**. Mã ứng dụng: `702ae98fae7d6f3bc2bb66dbc8b1096f443d0042`
trên `dev`; hai file test SEAT-74 chưa commit.

**Kết luận theo phạm vi người phụ trách chốt ngày 07/12/2026: các luồng đã
kiểm thử đạt, không có lỗi cần xử lý trong SEAT-74.** Backend đạt 23/23 ca;
web và Android đã chạy các luồng chính, gồm camera QR check-in #40.
Phần dữ liệu dashboard được người phụ trách chấp nhận là dữ liệu mẫu;
build CV Docker không nằm trong phạm vi hiện tại. Đây là chấp nhận phạm vi,
không phải xác nhận đã sửa hành vi dashboard. Các ca chưa chạy vẫn ghi rõ
trong bảng TC và không được tính Pass. Chưa commit, push hoặc mở PR.

## Môi trường và cách chạy

- Windows, Docker Desktop; PostgreSQL **16.6**, Python **3.12.16**, pytest
  **9.2.0**, Mailpit **v1.20** nhận email qua SMTP thật trong mạng thử nghiệm.
  Không gửi email ra ngoài, không mock xác thực/HTTP/database.
- Xuất mã đã commit bằng `git archive HEAD` vào Downloads, dựng project Compose
  riêng `seat74` với volume mới `seat74_postgres_data`, database `seat74`.
  Năm thay đổi CV có sẵn trong working tree không tham gia bản build này.
- Backend `localhost:57400`, web `localhost:57430`, Mailpit `localhost:57425`.
  OTP TTL 5 phút, cooldown 60 giây, tối đa 5 lần sai; booking 30–120 phút,
  1 lượt/ngày, cách lượt 15 phút, hạn hủy 30 phút; check-in/no-show 15 phút.
- Chỉ để quan sát nhanh trạng thái CV, đặt stale **10 giây**, offline **20 giây**;
  đây là cấu hình thử nghiệm, không đổi mặc định sản phẩm.
- Hai file test chỉ chạy khi `SEAT74_ALLOW_TEST_DATA=1`; URL database phải là
  PostgreSQL tên `seat74`. Cần thêm `SEAT74_BASE_URL`, `SEAT74_MAIL_URL`,
  `SEAT74_DATABASE_URL`; không đưa thông tin đăng nhập thật vào lệnh/báo cáo.
  Fixture tạo tên ngẫu nhiên, dọn dữ liệu thuộc fixture, không truncate bảng.

Lệnh pytest trong container có source backend, pytest, httpx và các biến trên:

```sh
PYTHONPATH=backend python -m pytest tests/test_otp_booking_flow.py \
  tests/test_checkin_noshow_flow.py -p no:cacheprovider -v --tb=short \
  --junitxml=results.xml
```

Lệnh thực tế dùng Compose runner, mount `/tests` chỉ đọc và ghi XML ra `/evidence`:

```sh
python -m pytest /tests/test_otp_booking_flow.py /tests/test_checkin_noshow_flow.py \
  -p no:cacheprovider -v --tb=short --junitxml=/evidence/results.xml
```

Kết quả cuối: **23 passed in 23.03s**, gồm 13 ca OTP/booking và 10 ca QR/no-show.
Lệnh khởi tạo, override Compose và cấu hình giả được giữ trong thư mục bằng
chứng để chạy lại; không cần sửa cấu hình trong repository.

## Kết quả theo TC

| TC | Kết quả thực tế | Trạng thái / bằng chứng |
| --- | --- | --- |
| TC-05 | OTP → token thật → phòng khả dụng → booking 201; từ chối nhóm dưới 7, quá sức chứa, thời lượng ngắn và giờ quá khứ; giới hạn một lượt/ngày; không lưu booking sai. Web đặt thành công ở 360 và 1440 px. | Pass phần đã chạy; `pytest.log`, ảnh `web-booking-*`, `web-qr-*`. |
| TC-06 | Tài khoản khác đặt cùng phòng/khung giờ nhận 409 `booking_conflict`. | Pass; test `test_otp_to_booking_and_duplicate_409`. |
| TC-07 | Hai HTTP request đồng thời qua Barrier trả đúng một 201, một 409; truy vấn PostgreSQL xác nhận chỉ một booking. | Pass; test `test_concurrent_booking_persists_exactly_one`. |
| TC-08 | Phát hành QR qua API; đúng giờ 200 và chỉ một check-in được lưu; dùng lại 409, chữ ký sai 401, token hết hạn 401, trước giờ/qua 15 phút 409, token bị thu hồi 401, sai chủ booking 403. Web hiển thị QR thật ở hai viewport. | Pass API và phát hành/hiển thị QR web; camera Android đã quét và check-in thành công #40; các ca QR lỗi trên APK chưa chạy. |
| TC-09 | Chưa đủ 15 phút chưa no-show; đúng mốc 15 phút chuyển no-show, ghi thời điểm, booking khác đặt được phần giờ còn lại; lượt đã check-in giữ nguyên; worker nền thật cũng xử lý lượt quá hạn. | Pass backend; hai ca biên dùng `mark_no_shows(now=...)` trên PostgreSQL; không giả lập HTTP/service. |
| BR hủy | Trước giờ bắt đầu 31 phút hủy 204; còn 29 phút bị 409 và giữ trạng thái; hủy giải phóng khung giờ để người khác đặt. Web hủy và bỏ QR thành công ở 360 px. | Pass phần đã chạy. |
| TC-12 | Volume mới bootstrap schema và backend/DB hoạt động. Sau `down` không xóa volume rồi `up` lại db/mailpit/backend/frontend, booking #17 và 3 CountEvent giữ nguyên. Tuy nhiên `up -d --build` toàn bộ dừng tại CV vì hash gói tải về không khớp. | **Lần đầu Blocked; chạy lại Pass trên project/volume mới**; xem phần bổ sung Compose. Đây là môi trường project/volume sạch trên máy hiện tại, không phải máy/VM mới. |
| TC-15 | SMTP sink nhận OTP, login tạo user/session; mã sai, hết hạn, dùng lại, hết 5 lần thử bị 401; gửi lại sớm 429, domain ngoài allowlist 422; logout thu hồi token. Web login OTP ở 360 và 1440 px. | Pass trong SMTP nội bộ; chưa xác minh email đến hộp thư trường bên ngoài. |
| TC-16 | API từ chối đặt `free_area` bằng 422; catalog đặt phòng web chỉ có phòng chuyên đề. | Pass phần đã chạy. |
| TC-17 | Đã build APK từ đúng source dev trong container JDK/SDK; `BUILD SUCCESSFUL in 2m 38s`. APK 12,120,810 bytes, trỏ API thử nghiệm 57400. Đã cài/mở APK và chạy OTP, CS1/CS3, booking #39, cấp QR, hủy trên BlueStacks Android 9; camera QR đã check-in thành công #40. | **Pass các luồng đã chạy, gồm camera QR #40; còn ca lỗi APK/ma trận thiết bị**; `android-build-final.log`, `apk-info.json`, APK trong `06-android`. Không suy ra Pass từ build. |
| TC-18 | Danh sách lọc CS1/CS3 có đúng `campus_code`, chứa phòng fixture tương ứng và hai tập ID không giao nhau; API nhận đặt phòng CS3 vẫn áp dụng quota cùng tài khoản. | Pass API; Android đã quan sát CS1/CS3; chưa kiểm chứng toàn bộ ID qua UI. |
| TC-22 | CV EventClient của mã đã commit gửi IN qua HTTP thật. Gửi trùng UUID được nhận lại nhưng không cộng thêm; UUID cùng nội dung khác trả 409, giờ không múi giờ và direction sai trả 422, thiếu key trả 401. | Pass 5 kiểm tra hợp đồng bổ sung; `cv-contract-results.json`. Không đánh giá chất lượng YOLO/camera ở lần chạy này. |
| Sprint 4 / TC-03 | Trang phòng cập nhật rồi chuyển fresh → stale → offline khi dừng gửi. Màn tổng quan còn hiển thị số/nhãn mật độ của phòng offline khi tổng cơ sở bị insufficient. | Pass trang chi tiết; hành vi dữ liệu tổng quan được người phụ trách chấp nhận trong phạm vi hiện tại, xem ghi chú bên dưới. |

Các test QR cần thời gian hiện tại dùng fixture dịch giờ booking/token trong
database thử nghiệm để không chờ 15 phút thật. Test biên no-show truyền `now`
vào hàm production và commit thật; một ca riêng xác nhận worker nền qua HTTP.
Đây không phải bằng chứng quét camera hoặc đồng hồ giả trên thiết bị Android.

## Web, độ trễ và video

Chạy bằng Browser trong ChatGPT, với `VITE_USE_MOCK=false` và backend thật.
Viewport CSS được đọc từ DOM: **360 × 800** và **1440 × 900**; không thấy cuộn
ngang toàn trang ở các màn đã chạy. Ảnh có thể nhỏ hơn viewport do scrollbar
và vùng capture của Browser. Không coi đây là kiểm thử Chrome/Safari/Edge đầy
đủ hay kiểm thử touch trên điện thoại thật.

| Màn | 360 px | 1440 px |
| --- | --- | --- |
| OTP | Gửi và xác minh thành công | Gửi và xác minh thành công |
| Đặt phòng | Booking #16 tạo qua form, ngày mai, 7 người, MSSV giả | Booking #17 tạo qua form tương tự |
| QR / lịch đặt | Vé và QR xuất hiện | Vé và QR xuất hiện |
| Hủy | Xác nhận hủy #16; lịch báo đã hủy, không còn QR | Chưa chạy hủy ở viewport này |

Đo từ thời điểm EventClient bắt đầu gửi tới quan sát DOM đầu tiên khớp số mới,
không bấm làm mới. Đồng hồ sender và Browser dùng cùng máy Windows/Docker.

| Trang | Số mẫu | Thời gian quan sát |
| --- | ---: | --- |
| `/rooms/2` | 2 | **2.758 s**, **1.582 s** |
| `/dashboard` | 1 | **4.001 s** |

Ba mẫu đều dưới 5 giây nhưng **không đủ tính p95 hoặc bảo đảm SLA**. Dashboard
đang đặt chu kỳ `30_000` ms, nên mẫu 4 giây không chứng minh mọi thời điểm đều
đạt 5 giây. Cần kiểm tra thêm chu kỳ sau khi chủ frontend xử lý WEB-01.

Bằng chứng cục bộ đặt tại **`C:\Users\haru\Downloads\SEAT-74-evidence`**:

- `pytest.log`, `results.xml`: lần chạy 23 ca cuối.
- `web-dashboard-360.jpg`, `web-booking-360.jpg`,
  `web-booking-success-360.jpg`, `web-qr-360.jpg`, `web-cancel-360.jpg`.
- `web-dashboard-1440.jpg`, `web-booking-1440.jpg`, `web-qr-1440.jpg`.
- `cv-room-latency.json`, `cv-video-result.json`, `dashboard-latency.json`;
  `cv-contract-results.json`, `cv-first-event.json`, `cv-second-event.json`.
- `cv-room-fresh.jpg`, `cv-room-stale.jpg`, `cv-room-offline.jpg`.
- **`cv-fresh-stale-offline.mp4`**: 31 giây, ghi ảnh Browser liên tiếp khoảng
  2 khung/giây, giữ khoảng thời gian thực; thấy chuyển fresh → stale → offline.
- **`dashboard-cv-update.mp4`**: khoảng 35 giây, ghi cập nhật tổng quan; cùng
  `dashboard-offline-status.jpg`, `dashboard-offline-dom.txt`,
  `dashboard-offline-api.json` chứng minh WEB-01.
- `compose-build.log`, `compose-down.log`, `compose-restart.log`,
  `persistence-before.txt`, `persistence-after.txt`, `containers.txt`.
- `android-blocked.txt`; các script tái hiện trong Downloads, không thuộc
  phạm vi source cần commit. Log blocked ban đầu được giữ làm lịch sử;
  kết quả Android hiện tại và video bổ sung xem các mục dưới.

Các tài khoản/MSSV là giả; QR trong ảnh thuộc database thử nghiệm. Không dùng
ảnh Mailpit/OTP làm bằng chứng và không đưa secret thật vào báo cáo.

## Lỗi và ghi chú phạm vi

**Không có lỗi cần xử lý theo phạm vi người phụ trách chốt.**

- Dashboard CS1 từng ghi nhận vẫn hiện số cũ khi offline; người phụ trách
  chấp nhận phần dữ liệu mẫu này trong lần nghiệm thu hiện tại.
- Không đưa build CV Docker vào danh sách lỗi hiện tại.
- SEAT-102 đã được tạo trước đó, giao Lê Thị Ngọc Thi; chưa đổi trạng thái
  trên Jira. Ghi chú này chỉ cập nhật cách phân loại trong báo cáo local.

## Bổ sung minh chứng web sau lần báo cáo đầu

- `web-flow.mp4`: ghi lại các trạng thái của luồng OTP → đăng nhập → đặt
  booking #35 → hiển thị QR → từ chối check-in trước giờ → hủy thành công.
  Không quay màn hình chứa mã OTP; dùng tài khoản và MSSV giả.
- `checkin-flow.mp4`: booking #36 check-in thành công qua form dán nội dung QR,
  dùng lại bị từ chối; lịch đặt hiển thị Đã check-in. Đây là nhập nội dung QR
  qua web, không phải quét camera Android.
- `noshow-flow.mp4`: booking #38 ở phòng chuyên đề 2 chuyển no-show, trong khi
  #36 ở phòng chuyên đề 1 vẫn checked_in. Thao tác Làm mới lịch đặt trên web
  để quan sát trạng thái; log PostgreSQL xác nhận trạng thái đã commit.
- Fixture thời gian chỉ tác động database `seat74`: dịch giờ #36 về trước
  hiện tại 1 phút và #38 về trước 16 phút để không phải chờ thật. Không sửa
  code hay cấu hình thời gian production; log ở `*-video-time-fixture.log`.
- `web-video-db-results.jsonl` xác nhận #35 cancelled, #36 checked_in có
  checkin_at, #38 no_show có no_show_at và không có checkin_at.
- Các video web này ghép ảnh chụp Browser theo từng bước, giữ khoảng thời
  gian giữa các ảnh (manifest `*-flow-frames.json`); không tuyên bố là quay
  liên tục 30 fps. Ảnh và video không thay thế kết quả 23 ca live API.

## Chạy lại toàn bộ Compose và môi trường mới

- Lần thử lại `up -d --build` project `seat74`: exit 0, CV/DB/backend healthy.
  Lỗi tải hash ban đầu không lặp lại; giữ nguyên source và kiểm tra hash.
- Dựng project **`seat74clean`**, network và volume PostgreSQL mới, các cổng
  **57500/57501/57530/57580/57525**, bằng đúng bản xuất `702ae98` và override
  test nằm ngoài repository. Log `compose-clean-bootstrap.log` xác nhận
  bootstrap database và khởi động đầy đủ DB/CV/backend/frontend/Adminer/Mailpit.
- Chạy lại hai file đầu ra trên HTTP/PostgreSQL mới: **23 passed in 12.77s**
  (`pytest-clean.log`, `clean-results.xml`). Không cộng thành 46 test khác nhau;
  đây là 23 ca được chạy lại trên môi trường mới.
- Tạo marker dữ liệu `SEAT74-PERSIST` ở database thử nghiệm. Sau khi `down`
  toàn bộ project rồi `up -d` lại không xóa volume, ID/code/name/capacity giữ
  nguyên: `80|SEAT74-PERSIST|SEAT74 persistence fixture|20`.
- Bằng chứng: `compose-clean-down.log`, `compose-clean-restart.log`,
  `clean-persistence-before.txt`, `clean-persistence-after.txt`,
  `compose-clean-containers.json`, `clean-health-results.json`.
- TC-12: **Pass trong môi trường project/volume cô lập**; vẫn không tuyên bố
  đã chạy trên một máy Windows/VM sạch hoàn toàn.
- Bộ kết quả gọn để review: **`C:\Users\haru\Downloads\SEAT-74-KET-QUA`**.
  Bản raw/cache/build ở `SEAT-74-evidence` không phải bộ cần commit hoặc gửi.

## Bổ sung Android và trạng thái đính kèm

- Build APK từ source `702ae98` trong `ghcr.io/cirruslabs/android-sdk:35`,
  Gradle 9.6.0. Không sửa các file Gradle/Kotlin trong repository.
- Lỗi SDK thiếu và TLS tải Kotlin đã được xử lý ở môi trường build: tải hai
  artifact qua HTTPS từ mirror chính thức `repo1.maven.org`, đối chiếu SHA-1
  công bố trước khi thêm cache; có SHA-256 trong `android-prefetch-results.json`.
  Không tắt TLS, kiểm tra chứng chỉ hoặc sửa repository dependency.
- **`BUILD SUCCESSFUL in 2m 38s`**, 38 task đã thực thi. APK được lưu tại
  `SEAT-74-KET-QUA/06-android/seat74-app-debug.apk` (**12,120,810 bytes**), API
  base URL được đối chiếu trong DEX là `http://10.0.2.2:57400/api/v1/`.
- SHA-256: `00a5eb20b74daa37f1d469b42c8ea8f33a25b26a183d003e5f021399821a4341`.
- Sau khi người dùng xác nhận tiếp tục, đã cài APK vào BlueStacks Android 9.
  Runtime evidence đã có cho OTP, xem CS1/CS3, booking, cấp QR và hủy.
  **Quét QR camera thành công #40 đã kiểm thử**; các ca lỗi APK/ma trận thiết bị chưa chạy, không tính toàn bộ TC-17 Pass.
- SEAT-74 đã có 8 attachment được xác minh: `pytest.log`, `results.xml`,
  `web-flow.mp4`, `checkin-flow.mp4`, `noshow-flow.mp4`,
  `cv-fresh-stale-offline.mp4`, `web-qr-360.jpg`, `web-qr-1440.jpg`.
  Báo cáo và log Compose mới được bổ sung sau bước tổng hợp này.

## Android runtime bổ sung — kết quả mới nhất

Đã dùng APK đúng checksum nêu trên, cài bằng nút Install APK của BlueStacks,
khởi chạy `vn.edu.uth.seatsense/.MainActivity` trên Android 9. Không sửa source.

| Luồng Android | Kết quả |
| --- | --- |
| Yêu cầu OTP qua SMTP sink và xác minh | Pass, vào trang chủ bằng tài khoản giả `seat74-android@ut.edu.vn`. |
| CS1/CS3 và trạng thái dữ liệu | Pass phần quan sát: CS1 hiển thị camera mất kết nối, CS3 chưa có dữ liệu và không có nút đặt free_area. |
| Đặt phòng | Pass, phòng chuyên đề 1, ngày 06/12/2026 07:30–09:30, 7 người; tạo booking #39. |
| Cấp và hiển thị QR | Pass, thông báo cấp mã #39, QR và mã dự phòng xuất hiện. |
| Hủy trước hạn | Pass, xác nhận hủy #39; danh sách chờ về 0, đã hủy về 1. PostgreSQL xác nhận cancelled, participants=7, một token đã được phát hành. |
| Quét QR camera / check-in thành công từ APK | **Pass #40**: camera đọc QR thật, app báo thành công; DB có đúng một check-in `method=qr`. Xem phần xác nhận sau cùng. |

Ảnh trong `06-android`: `android-login.png`, `android-home.png`,
`android-booking-form.png`, `android-booking-success.png`,
`android-qr-issued.png`, `android-cancelled.png`, `android-cs3.png`.
`android-db-result.json` là đối chiếu database.
**`android-flow-slideshow.mp4` là slideshow 7 ảnh, mỗi ảnh 3 giây**, không phải
quay liên tục hay số đo độ trễ. Không có ảnh lưu mã OTP.

TC-17 đã đạt luồng camera QR thành công; còn các ca lỗi trên APK/ma trận thiết bị,
không tuyên bố nghiệm thu toàn bộ. Không còn chờ quyền cài APK.

## Android camera QR — kết quả xác nhận sau cùng

Ngày 05/12/2026 lúc khoảng 22:15 (Asia/Ho_Chi_Minh), người dùng đưa QR
trên điện thoại vào camera BlueStacks. Scanner của APK đọc mã, gọi backend
và hiện **Check-in thành công**; booking **#40**, Phòng chuyên đề 2, hiện
**Đã check-in**. PostgreSQL xác nhận `checked_in`, có `checkin_at` và đúng
một bản ghi `check_ins` với `method=qr`. Không gọi API check-in thay scanner.

- Ảnh thực tế: `06-android/android-camera-checkin-success.png`.
- Đối chiếu DB: `06-android/android-camera-checkin-db.json`.
- QR: `06-android/android-checkin-qr.png`, metadata cùng tên `.json`.
- Fixture chỉ trong DB thử nghiệm seat74: booking được tạo qua HTTP, sau đó
  chuyển sang PCD2 và dịch start_time về NOW()-1 phút để mở cửa sổ check-in.
  Token được cấp bằng CheckInService nguyên bản trong container thử nghiệm;
  bước cấp token này không được tính là một ca HTTP issue-token mới.
- **Luồng camera QR thành công đã Pass**, thay thế ghi chú thiếu/chưa chạy
  camera ở các mục lịch sử phía trên. Các ca lỗi QR trên Android và ma trận
  thiết bị/OS rộng hơn chưa chạy; không tuyên bố mọi ca TC-17 đều Pass.
- Chỉ lưu màn hình kết quả app; không lưu ảnh camera chứa người dùng.
