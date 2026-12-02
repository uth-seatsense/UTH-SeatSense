import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cancelAdminBooking, getAdminBookings } from "../services/api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const PAGE_SIZE = 20;
const STATUS_LABELS = {
  booked: "Đã đặt",
  checked_in: "Đã check-in",
  completed: "Hoàn tất",
  cancelled: "Đã hủy",
  no_show: "Vắng mặt",
};

function formatDateTime(value) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function LibrarianBookingsPage() {
  const { user } = useAuth();
  const [campusCode, setCampusCode] = useState("");
  const [roomId, setRoomId] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancelTarget, setCancelTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const loadBookings = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const data = await getAdminBookings({
        campusCode,
        roomId,
        date,
        status,
        limit: PAGE_SIZE,
        offset,
        signal,
      });
      setResult(data);
    } catch (loadError) {
      if (loadError.name !== "AbortError") setError(loadError.message || "Không tải được danh sách lượt đặt.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [campusCode, roomId, date, status, offset]);

  useEffect(() => {
    const controller = new AbortController();
    loadBookings(controller.signal);
    return () => controller.abort();
  }, [loadBookings]);

  if (user?.role !== "librarian" && user?.role !== "admin") {
    return (
      <main className="feature-page feature-page--narrow">
        <section className="feature-panel">
          <h1>Chỉ dành cho thủ thư</h1>
          <p>Tài khoản hiện tại không có quyền quản lý lượt đặt.</p>
          <Link to="/dashboard">Về tổng quan</Link>
        </section>
      </main>
    );
  }

  function resetFilters() {
    setCampusCode("");
    setRoomId("");
    setDate("");
    setStatus("");
    setOffset(0);
  }

  async function submitCancellation(event) {
    event.preventDefault();
    if (!cancelTarget || !reason.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await cancelAdminBooking(cancelTarget.id, reason.trim());
      setCancelTarget(null);
      setReason("");
      setNotice(`Đã hủy lượt đặt #${cancelTarget.id}; khung giờ đã được giải phóng.`);
      await loadBookings();
    } catch (cancelError) {
      setError(cancelError.message || "Không hủy được lượt đặt.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="feature-page librarian-bookings-page">
      <header className="feature-heading">
        <p className="eyebrow">Dành cho thủ thư</p>
        <h1>Quản lý phòng được đặt</h1>
        <p>Xem lượt đặt ở các cơ sở, theo dõi người đặt và xử lý yêu cầu hủy ngoại lệ.</p>
      </header>

      <section className="feature-panel">
        <div className="librarian-booking-filters" aria-label="Lọc lượt đặt">
          <label className="form-field">
            <span>Cơ sở</span>
            <select value={campusCode} onChange={(event) => { setCampusCode(event.target.value); setOffset(0); }}>
              <option value="">Tất cả cơ sở</option>
              <option value="CS1">Cơ sở 1</option>
              <option value="CS3">Cơ sở 3</option>
            </select>
          </label>
          <label className="form-field">
            <span>Mã phòng</span>
            <input inputMode="numeric" min="1" placeholder="ID phòng" type="number" value={roomId} onChange={(event) => { setRoomId(event.target.value); setOffset(0); }} />
          </label>
          <label className="form-field">
            <span>Ngày</span>
            <input type="date" value={date} onChange={(event) => { setDate(event.target.value); setOffset(0); }} />
          </label>
          <label className="form-field">
            <span>Trạng thái</span>
            <select value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }}>
              <option value="">Tất cả trạng thái</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="button button--quiet" type="button" onClick={resetFilters}>Xóa bộ lọc</button>
        </div>

        {error && <p className="feedback feedback--error" role="alert">{error}</p>}
        {notice && <p className="feedback feedback--success" role="status">{notice}</p>}
        <div className="librarian-booking-summary" aria-live="polite">
          {loading ? "Đang tải danh sách…" : `${result.total} lượt đặt`}
        </div>

        <div className="librarian-booking-table-wrap">
          <table className="librarian-booking-table">
            <thead><tr><th>Lượt đặt</th><th>Phòng</th><th>Người đặt</th><th>Thời gian</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {!loading && result.items.length === 0 && <tr><td colSpan="6" className="librarian-booking-empty">Không có lượt đặt phù hợp bộ lọc.</td></tr>}
              {result.items.map((booking) => (
                <tr key={booking.id}>
                  <td>#{booking.id}<small>{booking.campus_code}</small></td>
                  <td><strong>{booking.room_name}</strong><small>{booking.room_code}</small></td>
                  <td><strong>{booking.user_display_name}</strong><small>{booking.user_email}</small></td>
                  <td>{formatDateTime(booking.starts_at)}<small>đến {formatDateTime(booking.ends_at)}</small></td>
                  <td>
                    <span className={`librarian-booking-status status-${booking.status}`}>{STATUS_LABELS[booking.status] ?? booking.status}</span>
                    {booking.cancellation_reason && <small className="librarian-cancellation-reason"><strong>Lý do hủy:</strong> {booking.cancellation_reason}</small>}
                  </td>
                  <td>{booking.status === "booked" ? <button className="button button--quiet" type="button" onClick={() => { setCancelTarget(booking); setReason(""); }}>Hủy lượt</button> : <span className="librarian-booking-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <footer className="librarian-booking-pagination">
          <span>Trang {Math.floor(offset / PAGE_SIZE) + 1} / {Math.max(1, Math.ceil(result.total / PAGE_SIZE))}</span>
          <div>
            <button className="button button--quiet" disabled={offset === 0 || loading} type="button" onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Trước</button>
            <button className="button button--quiet" disabled={offset + PAGE_SIZE >= result.total || loading} type="button" onClick={() => setOffset(offset + PAGE_SIZE)}>Sau</button>
          </div>
        </footer>
      </section>

      {cancelTarget && <div className="librarian-cancel-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setCancelTarget(null); }}>
        <section className="feature-panel librarian-cancel-dialog" role="dialog" aria-modal="true" aria-labelledby="librarian-cancel-title">
          <h2 id="librarian-cancel-title">Hủy lượt đặt #{cancelTarget.id}</h2>
          <p>{cancelTarget.user_display_name} · {cancelTarget.room_name}</p>
          <form className="feature-form" onSubmit={submitCancellation}>
            <label className="form-field"><span>Lý do hủy</span><textarea maxLength={500} onChange={(event) => setReason(event.target.value)} required rows={3} value={reason} /></label>
            <div className="librarian-cancel-actions">
              <button className="button button--quiet" disabled={busy} onClick={() => setCancelTarget(null)} type="button">Đóng</button>
              <button className="button button--primary" disabled={busy || !reason.trim()} type="submit">{busy ? "Đang xử lý…" : "Xác nhận hủy"}</button>
            </div>
          </form>
        </section>
      </div>}
    </main>
  );
}
