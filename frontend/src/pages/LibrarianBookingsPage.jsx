import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import RoomAvailability from "../components/RoomAvailability.tsx";
import { cancelAdminBooking, completeAdminBooking, getAdminBookings, getRooms } from "../services/api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";

const PAGE_SIZE = 20;
const LIBRARY_TIME_ZONE = "Asia/Ho_Chi_Minh";
const STATUS_LABELS = {
  booked: "Đã đặt",
  checked_in: "Đã check-in",
  completed: "Hoàn tất",
  cancelled: "Đã hủy",
  no_show: "Vắng mặt",
};

function formatSlotTime(value) {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: LIBRARY_TIME_ZONE,
  }).format(new Date(value));
}

export default function LibrarianBookingsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedRoomCode = searchParams.get("roomCode")?.trim().toUpperCase() ?? "";
  const [campusCode, setCampusCode] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [roomId, setRoomId] = useState(() => searchParams.get("roomId") ?? "");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState({ items: [], total: 0 });
  const [scheduleRooms, setScheduleRooms] = useState([]);
  const [scheduleRoomId, setScheduleRoomId] = useState("");
  const [scheduleDate, setScheduleDate] = useState(() => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: LIBRARY_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const part = (type) => parts.find((item) => item.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  });
  const [scheduleRoomsLoading, setScheduleRoomsLoading] = useState(true);
  const [scheduleRoomsError, setScheduleRoomsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancelTarget, setCancelTarget] = useState(null);
  const [completeTarget, setCompleteTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!cancelTarget) return;
    const previousFocus = document.activeElement;
    dialogRef.current?.querySelector("textarea")?.focus();
    function handleKey(event) {
      if (event.key === "Escape" && !busy) setCancelTarget(null);
      if (event.key !== "Tab") return;
      const controls = [...dialogRef.current.querySelectorAll("textarea, button:not(:disabled)")];
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      previousFocus?.focus();
    };
  }, [cancelTarget, busy]);

  const loadBookings = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const data = await getAdminBookings({
        campusCode,
        bookingId,
        roomId,
        date,
        status,
        limit: PAGE_SIZE,
        offset,
        signal,
      });
      if (!signal?.aborted) setResult(data);
    } catch (loadError) {
      if (loadError.name !== "AbortError") setError(loadError.message || "Không tải được danh sách lượt đặt.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [campusCode, bookingId, roomId, date, status, offset]);

  useEffect(() => {
    const controller = new AbortController();
    loadBookings(controller.signal);
    return () => controller.abort();
  }, [loadBookings]);

  useEffect(() => {
    if (!isStaffRole(user?.role)) return undefined;
    const controller = new AbortController();
    getRooms({ signal: controller.signal })
      .then((rooms) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(rooms)) {
          throw new Error("Danh sách phòng trả về không hợp lệ.");
        }
        if (!searchParams.get("roomId") && requestedRoomCode) {
          const requestedRoom = rooms.find((room) =>
            String(room.code ?? room.room_code ?? "").trim().toUpperCase() === requestedRoomCode,
          );
          if (requestedRoom?.id != null) setRoomId(String(requestedRoom.id));
        }
        const activeRooms = rooms
          .filter((room) => room.is_active && room.room_type === "topic_room")
          .sort((left, right) =>
            `${left.campus_code ?? ""} ${left.name}`.localeCompare(
              `${right.campus_code ?? ""} ${right.name}`,
              "vi",
            ),
          );
        setScheduleRooms(activeRooms);
        setScheduleRoomId((currentRoomId) =>
          activeRooms.some((room) => String(room.id) === currentRoomId)
            ? currentRoomId
            : String(activeRooms[0]?.id ?? ""),
        );
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setScheduleRoomsError(loadError.message || "Không tải được danh sách phòng.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setScheduleRoomsLoading(false);
      });
    return () => controller.abort();
  }, [user?.role, requestedRoomCode, searchParams]);

  if (!isStaffRole(user?.role)) {
    return (
      <main className="feature-page feature-page--narrow">
        <section className="feature-panel">
          <h1>Chỉ dành cho nhân viên thư viện</h1>
          <p>Tài khoản hiện tại không có quyền quản lý lượt đặt.</p>
          <Link to="/dashboard">Về tổng quan</Link>
        </section>
      </main>
    );
  }

  function resetFilters() {
    setCampusCode("");
    setBookingId("");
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

  async function submitEarlyCompletion() {
    if (!completeTarget) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await completeAdminBooking(completeTarget.id);
      const completedId = completeTarget.id;
      setCompleteTarget(null);
      setNotice(`Đã trả phòng sớm cho lượt đặt #${completedId}; phòng hiện đã trống.`);
      await loadBookings();
    } catch (completeError) {
      setError(completeError.message || "Không hoàn tất trả phòng sớm.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="feature-page librarian-bookings-page">
      <header className="feature-heading">
        <h1>Quản lý phòng được đặt</h1>
      </header>

      <section className="feature-panel librarian-booking-schedule">
        <div className="librarian-section-heading">
          <div><h2>Khung giờ booking</h2></div>
        </div>
        <div className="librarian-booking-schedule-controls">
          <label className="form-field">
            <span>Phòng xem khung giờ</span>
            <select
              value={scheduleRoomId}
              disabled={scheduleRoomsLoading || scheduleRooms.length === 0}
              onChange={(event) => setScheduleRoomId(event.target.value)}
            >
              {scheduleRooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name} ({room.code}) · {room.campus_code ?? "Chưa rõ cơ sở"}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Ngày xem</span>
            <input
              type="date"
              required
              value={scheduleDate}
              onChange={(event) => {
                if (event.target.value) setScheduleDate(event.target.value);
              }}
            />
          </label>
        </div>
        {scheduleRoomsLoading ? (
          <p role="status">Đang tải danh sách phòng…</p>
        ) : scheduleRoomsError ? (
          <p className="feedback feedback--error" role="alert">{scheduleRoomsError}</p>
        ) : scheduleRoomId ? (
          <RoomAvailability
            key={`${scheduleRoomId}-${scheduleDate}`}
            roomId={Number(scheduleRoomId)}
            selectedDate={scheduleDate}
            timeZone={LIBRARY_TIME_ZONE}
            showFullDaySchedule
          />
        ) : (
          <p>Không có phòng đặt được.</p>
        )}
      </section>

      <section className="feature-panel">
        <div className="librarian-section-heading"><div><h2>Danh sách lượt đặt</h2></div><button type="button" className="button button--quiet" disabled={loading} onClick={() => loadBookings()}>Làm mới</button></div>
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
            <span>Mã lượt đặt</span>
            <input inputMode="numeric" min="1" placeholder="Nhập mã lượt đặt" type="number" value={bookingId} onChange={(event) => { setBookingId(event.target.value); setOffset(0); }} />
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
        <div className="librarian-booking-table-wrap">
          <table className="librarian-booking-table">
            <thead><tr><th>Mã lượt đặt</th><th>Phòng</th><th>Người đặt</th><th>Thời gian</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan="6" className="librarian-booking-empty">Đang tải lượt đặt…</td></tr>}
              {!loading && !error && result.items.length === 0 && <tr><td colSpan="6" className="librarian-booking-empty">Không có lượt đặt phù hợp bộ lọc.</td></tr>}
              {!loading && !error && result.items.map((booking) => (
                <tr key={booking.id}>
                  <td>#{booking.id}<small>{booking.campus_code}{booking.participant_count ? ` · ${booking.participant_count} người` : ""}</small></td>
                  <td><strong>{booking.room_name}</strong><small>{booking.room_code}</small></td>
                  <td><strong>{booking.user_display_name}</strong><small>{booking.user_email}</small></td>
                  <td><strong className="librarian-booking-slot">{formatSlotTime(booking.starts_at)} → {formatSlotTime(booking.ends_at)}</strong></td>
                  <td>
                    <span className={`librarian-booking-status status-${booking.status}`}>{STATUS_LABELS[booking.status] ?? booking.status}</span>
                    {booking.cancellation_reason && <small className="librarian-cancellation-reason"><strong>Lý do hủy:</strong> {booking.cancellation_reason}</small>}
                  </td>
                  <td>
                    {booking.status === "booked" ? (
                      <button className="button button--quiet" type="button" onClick={() => { setCancelTarget(booking); setReason(""); }}>Hủy lượt</button>
                    ) : booking.status === "checked_in" ? (
                      <button className="button button--quiet" type="button" onClick={() => setCompleteTarget(booking)}>Trả phòng sớm</button>
                    ) : (
                      <span className="librarian-booking-muted">—</span>
                    )}
                  </td>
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
        <section ref={dialogRef} className="feature-panel librarian-cancel-dialog" role="dialog" aria-modal="true" aria-labelledby="librarian-cancel-title">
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

      {completeTarget && <div className="librarian-cancel-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setCompleteTarget(null); }}>
        <section className="feature-panel librarian-cancel-dialog" role="dialog" aria-modal="true" aria-labelledby="librarian-complete-title">
          <h2 id="librarian-complete-title">Trả phòng sớm lượt đặt #{completeTarget.id}?</h2>
          <p>{completeTarget.user_display_name} · {completeTarget.room_name}</p>
          <p>Trạng thái lượt đặt sẽ chuyển sang Hoàn tất và giải phóng phòng ngay trên Tổng quan.</p>
          <div className="librarian-cancel-actions">
            <button className="button button--quiet" disabled={busy} onClick={() => setCompleteTarget(null)} type="button">Đóng</button>
            <button className="button button--primary" disabled={busy} onClick={submitEarlyCompletion} type="button">{busy ? "Đang xử lý…" : "Xác nhận trả phòng"}</button>
          </div>
        </section>
      </div>}
    </main>
  );
}
