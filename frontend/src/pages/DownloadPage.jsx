import AppSidebar from "../components/AppSidebar";
import AppTopbar from "../components/AppTopbar";
import "../styles/download.css";
import { useEffect } from "react";

export default function DownloadPage() {
  useEffect(() => {
    document.title = "UTH-SeatSense | Tải ứng dụng";
  }, []);
  return (
    <div className="dashboard-v2 uth-app-shell">
      <AppSidebar />
      <div className="dash-workspace uth-app-workspace">
        <AppTopbar />
        <main className="dash-main dl">
          <h1>Tải ứng dụng</h1>
          <section className="dl-hero">
            <div className="dl-copy">
              <h2>
                Thư viện UTH
                <br />
                <span>trong tầm tay</span>
              </h2>
              <p>
                Xem chỗ trống, đặt phòng và quét mã QR ngay trên điện thoại.
              </p>
              <div className="dl-row">
                <span className="material-symbols-outlined" aria-hidden="true">
                  android
                </span>
                <div>
                  <strong>Android</strong>
                  <small>Android 8.0 trở lên · 11,7 MB</small>
                </div>
                <a href="/UTH-SeatSense.apk" download="UTH-SeatSense.apk">
                  <span
                    className="material-symbols-outlined"
                    aria-hidden="true"
                  >
                    download
                  </span>
                  Tải APK
                </a>
              </div>
              <div className="dl-row">
                <svg
                  width="32"
                  height="36"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  fill="#808b90"
                >
                  <path d="M17 0c0 3-2 5-5 5 0-2.5 2-4.7 5-5M21 8c-4 2.4-3.4 7.5.6 9-1.1 3-3.3 7-5.6 7-1.6 0-2.4-1-4.1-1s-2.6 1-4 1C4 24 0 14 2.8 9c1.5-3 4.4-4 7-3l2.2.8C15 5.8 18 4.4 21 8" />
                </svg>
                <strong>iOS</strong>
                <span className="dl-soon">Sắp ra mắt</span>
              </div>
            </div>
            <div className="dl-art" aria-hidden="true">
              <img src="/mobile-preview.png" alt="" />
            </div>
          </section>
          <section className="dl-guide">
            <h2>
              <span className="material-symbols-outlined" aria-hidden="true">
                menu_book
              </span>{" "}
              Hướng dẫn cài đặt Android
            </h2>
            <ol>
              {["Tải tệp APK", "Mở tệp đã tải", "Chọn Cài đặt"].map((s, i) => (
                <li key={s}>
                  <b>{i + 1}</b>
                  {s}
                </li>
              ))}
            </ol>
            <small>
              Bản thử nghiệm (debug) dành cho Android. Chỉ tải và cài đặt tệp từ
              trang UTH-SeatSense. Nếu Android báo xung đột chữ ký, bạn cần gỡ
              bản cũ trước khi cài. Thao tác này xóa dữ liệu ứng dụng trên máy.
            </small>
          </section>
        </main>
      </div>
    </div>
  );
}
