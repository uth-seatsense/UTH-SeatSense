import AppSidebar from "../components/AppSidebar.tsx";
import AppTopbar from "../components/AppTopbar.tsx";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { getBookings, isMockEnabled } from "../services/api.js";
import { getPreferences, updatePreferences } from "../services/profileApi.js";
import fixtures from "../../mocks/my-bookings.json";
import "../styles/profile.css";

function Icon({ children }) {
  return (
    <span className="material-symbols-outlined" aria-hidden="true">
      {children}
    </span>
  );
}
const labels = {
  booked: "Chờ check-in",
  checked_in: "Đã check-in",
  completed: "Đã hoàn thành",
  cancelled: "Đã hủy",
  no_show: "Không đến",
};
const time = (value) =>
  new Date(value).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  });
const date = (value) =>
  new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
export default function ProfilePage() {
  const { user, saveProfile } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preferences, setPreferences] = useState(null);
  const [preferencesError, setPreferencesError] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ display_name: "", student_code: "" });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const mock = isMockEnabled();
  const name = user?.display_name || "Sinh viên UTH";
  const initials = name
    .split(/\s+/)
    .slice(-2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  useEffect(() => {
    const controller = new AbortController();
    const now = Date.now();
    const request = mock
      ? Promise.resolve(
          fixtures.map((item) => ({
            ...item,
            starts_at: new Date(
              now + item.offset_minutes * 60000,
            ).toISOString(),
            ends_at: new Date(
              now + (item.offset_minutes + 120) * 60000,
            ).toISOString(),
          })),
        )
      : getBookings({ signal: controller.signal });
    request
      .then((items) => {
        if (!controller.signal.aborted) setBookings(items);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [mock]);
  useEffect(() => {
    const controller = new AbortController();
    getPreferences({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setPreferences(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setPreferencesError(err.message);
      });
    return () => controller.abort();
  }, []);

  async function togglePreference(field) {
    if (!preferences || savingPreferences) return;
    const next = { ...preferences, [field]: !preferences[field] };
    setSavingPreferences(true);
    setPreferencesError("");
    try {
      setPreferences(await updatePreferences(next));
      setNotice("Đã lưu tùy chọn thông báo vào tài khoản.");
    } catch (err) {
      setPreferencesError(err.message);
    } finally {
      setSavingPreferences(false);
    }
  }
  async function submitProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileError("");
    try {
      await saveProfile({
        display_name: draft.display_name.trim(),
        student_code: draft.student_code || null,
      });
      setEditing(false);
      setNotice("Đã cập nhật hồ sơ.");
    } catch (err) {
      setProfileError(err.message);
    } finally {
      setSavingProfile(false);
    }
  }
  const attended = bookings.filter((item) =>
    ["completed", "checked_in"].includes(item.status),
  ).length;
  const missed = bookings.filter((item) => item.status === "no_show").length;
  const attendance =
    !loading && !error && attended + missed > 0
      ? Math.round((attended / (attended + missed)) * 100)
      : null;
  const recent = [...bookings]
    .sort((a, b) => new Date(b.starts_at) - new Date(a.starts_at))
    .slice(0, 3);
  return (
    <div className="pf-shell uth-app-shell">
      <AppSidebar />
      <div className="pf-workspace uth-app-workspace">
        <AppTopbar />
        <main className="pf-content">
          <div className="pf-heading">
            <div>
              <p>
                Hệ thống UTH-SeatSense <span>/</span> <b>Hồ sơ cá nhân</b>
              </p>
              <h1>Hồ sơ & Tài khoản Sinh viên</h1>
            </div>
            <span className="pf-pill">
              ● {mock ? "Chế độ xem thử" : "Tài khoản đã đăng nhập"}
            </span>
          </div>
          {notice && (
            <div className="pf-notice" role="status">
              {notice}
              <button aria-label="Đóng thông báo" onClick={() => setNotice("")}>
                ×
              </button>
            </div>
          )}
          <section
            className="pf-card pf-identity"
            aria-label="Thông tin cá nhân"
          >
            <div className="pf-avatar" aria-label={`Đại diện ${name}`}>
              {initials}
              <span>
                <Icon>verified</Icon>
              </span>
            </div>
            <div className="pf-details">
              <h2>{name}</h2>
              <p>
                <Icon>badge</Icon>MSSV:{" "}
                <strong>{user?.student_code || "Chưa cập nhật"}</strong>
                <span>
                  {{
                    student: "Sinh viên",
                    librarian: "Thủ thư",
                    admin: "Quản trị viên",
                  }[user?.role] || "Tài khoản UTH"}
                </span>
              </p>
              <p>
                <Icon>mail</Icon>
                <a href={`mailto:${user?.email}`}>{user?.email}</a>
              </p>
              <p className="pf-muted">
                <Icon>verified_user</Icon>Thông tin từ tài khoản đăng nhập
                UTH-SeatSense
              </p>
            </div>
            <div className="pf-actions">
              <button
                onClick={() => {
                  setDraft({
                    display_name: name,
                    student_code: user?.student_code || "",
                  });
                  setProfileError("");
                  setEditing(true);
                }}
              >
                <Icon>edit_note</Icon>Chỉnh sửa thông tin
              </button>
              <Link to="/my-bookings">
                <Icon>badge</Icon>Xem vé điện tử của tôi
              </Link>
            </div>
          </section>
          {editing && (
            <section className="pf-card pf-edit" aria-label="Chỉnh sửa hồ sơ">
              <form className="feature-form" onSubmit={submitProfile}>
                <h2>Chỉnh sửa thông tin</h2>
                <label className="form-field">
                  <span>Họ và tên</span>
                  <input
                    required
                    maxLength={100}
                    value={draft.display_name}
                    onChange={(event) =>
                      setDraft({ ...draft, display_name: event.target.value })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Mã số sinh viên</span>
                  <input
                    inputMode="numeric"
                    pattern="[0-9]{1,30}"
                    maxLength={30}
                    value={draft.student_code}
                    onChange={(event) =>
                      setDraft({ ...draft, student_code: event.target.value })
                    }
                  />
                </label>
                <p className="pf-settings-note">
                  MSSV do bạn cung cấp, chưa xác minh với nhà trường. Email và
                  vai trò không thể tự thay đổi.
                </p>
                {profileError && (
                  <p role="alert" className="feedback feedback--error">
                    {profileError}
                  </p>
                )}
                <div className="pf-actions">
                  <button type="submit" disabled={savingProfile}>
                    {savingProfile ? "Đang lưu..." : "Lưu thông tin"}
                  </button>
                  <button
                    type="button"
                    disabled={savingProfile}
                    onClick={() => setEditing(false)}
                  >
                    Hủy
                  </button>
                </div>
              </form>
            </section>
          )}
          <div className="pf-stats">
            <section className="pf-card pf-stat">
              <div className="pf-stat-label">
                Mượn phòng chuyên đề<Icon>meeting_room</Icon>
              </div>
              <p className="pf-number">
                {loading || error ? "—" : bookings.length} <span>lượt</span>
              </p>
              <div className="pf-stat-meta">
                <span className="pf-pill">
                  {
                    bookings.filter((item) => item.status === "completed")
                      .length
                  }{" "}
                  lượt hoàn thành
                </span>
                <span>
                  {bookings.filter((item) => item.status === "no_show").length}{" "}
                  vi phạm No-show
                </span>
              </div>
              <div className="pf-rule" />
            </section>
            <section className="pf-card pf-stat">
              <div className="pf-stat-label">
                Tỷ lệ tham gia<Icon>workspace_premium</Icon>
              </div>
              <p className="pf-number">
                {attendance ?? "—"} <span>%</span>
              </p>
              <div className="pf-stat-meta">
                {attendance == null
                  ? "Chưa có lượt tham gia được ghi nhận"
                  : "Tính từ các lượt đã check-in và không đến"}
              </div>
              <div className="pf-rule" />
            </section>
          </div>
          <section className="pf-card pf-history">
            <header>
              <h2>
                <Icon>history</Icon>Lịch sử đặt phòng & Hoạt động gần đây
              </h2>
              <Link to="/my-bookings">Xem toàn bộ lịch sử ›</Link>
            </header>
            {loading ? (
              <p className="pf-empty" role="status">
                Đang tải lịch sử đặt phòng...
              </p>
            ) : error ? (
              <p className="pf-empty" role="alert">
                Không thể tải lịch sử: {error}
              </p>
            ) : !recent.length ? (
              <p className="pf-empty">
                Bạn chưa có lượt đặt nào.{" "}
                <Link to="/booking">Đặt phòng đầu tiên</Link>
              </p>
            ) : (
              <div className="pf-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Mã đặt chỗ</th>
                      <th>Không gian / Phòng</th>
                      <th>Cơ sở & Vị trí</th>
                      <th>Thời gian dự kiến</th>
                      <th>Thời lượng</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link to="/my-bookings">#BK-{item.id}</Link>
                        </td>
                        <td>
                          <strong>{item.room?.name || "Phòng học"}</strong>
                        </td>
                        <td>
                          {[item.room?.campus_code, item.room?.location]
                            .filter(Boolean)
                            .join(" · ") || "Chưa cập nhật"}
                        </td>
                        <td>
                          {time(item.starts_at)} – {time(item.ends_at)}
                          <small>{date(item.starts_at)}</small>
                        </td>
                        <td>
                          {Math.round(
                            (new Date(item.ends_at) -
                              new Date(item.starts_at)) /
                              36000,
                          ) / 100}{" "}
                          giờ
                        </td>
                        <td>
                          <span
                            className={`pf-status pf-status-${item.status}`}
                          >
                            {labels[item.status] || item.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="pf-card pf-settings" id="account-settings">
            <h2>
              <Icon>tune</Icon>Cài đặt tài khoản & Tùy chọn thông báo
            </h2>
            <label className="pf-setting">
              <span>
                <strong>Nhắc giờ hẹn đặt phòng trước 15 phút</strong>
                <small>
                  Hiển thị nhắc lịch trong mục thông báo của ứng dụng
                </small>
              </span>
              <input
                type="checkbox"
                checked={preferences?.reminder ?? false}
                disabled={!preferences || savingPreferences}
                onChange={() => togglePreference("reminder")}
              />
            </label>
            <label className="pf-setting">
              <span>
                <strong>Cảnh báo giải phóng chỗ tự động</strong>
                <small>Cảnh báo nếu chưa check-in để tránh vi phạm</small>
              </span>
              <input
                type="checkbox"
                checked={preferences?.release ?? false}
                disabled={!preferences || savingPreferences}
                onChange={() => togglePreference("release")}
              />
            </label>
            <p className="pf-settings-note">
              Tùy chọn được lưu trên tài khoản và áp dụng cho thông báo trong
              ứng dụng.
            </p>
            {preferencesError && (
              <p role="alert" className="feedback feedback--error">
                Không thể tải hoặc lưu tùy chọn: {preferencesError}
              </p>
            )}
            <div className="pf-settings-options">
              <div>
                <small>Giao diện hiển thị</small>
                <span>
                  <Icon>light_mode</Icon>Chế độ Sáng (Mặc định)
                </span>
              </div>
              <div>
                <small>Ngôn ngữ</small>
                <span>
                  <Icon>language</Icon>Tiếng Việt (UTH)
                </span>
              </div>
            </div>
          </section>
          <footer className="pf-footer">
            © {new Date().getFullYear()} UTH-SeatSense · Hệ thống Quản trị Chỗ
            ngồi & Đặt phòng thông minh
          </footer>
        </main>
      </div>
    </div>
  );
}
