import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { createBooking, getBookingAvailability, getTopicRooms } from "../services/api.js";

type Room = {
  id: number;
  code: string;
  name: string;
  capacity: number;
  campus_code: string | null;
  building: string | null;
  location: string | null;
};

type AvailabilitySlot = { starts_at: string; ends_at: string };

function localDate(value: Date) {
  const adjusted = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 10);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function Icon({ children }: { children: string }) {
  return <span className="material-symbols-outlined" aria-hidden="true">{children}</span>;
}

export default function BookingPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const today = localDate(new Date());
  const maxDate = localDate(new Date(Date.now() + 7 * 86_400_000));
  const [campusCode, setCampusCode] = useState("CS1");
  const [date, setDate] = useState(today);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [startTime, setStartTime] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [participants, setParticipants] = useState(2);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [serverResponse, setServerResponse] = useState<{
    status: number;
    code: string;
  } | null>(null);

  const selectedRoom = rooms.find((room) => room.id === roomId) ?? null;
  const selectedStart = useMemo(
    () => (date && startTime ? new Date(`${date}T${startTime}:00`) : null),
    [date, startTime],
  );
  const selectedEnd = selectedStart
    ? new Date(selectedStart.getTime() + durationMinutes * 60_000)
    : null;
  const fitsAvailability = Boolean(
    selectedStart && selectedEnd && availability.some((slot) =>
      selectedStart >= new Date(slot.starts_at) &&
      selectedEnd <= new Date(slot.ends_at),
    ),
  );
  const maxParticipants = Math.min(6, selectedRoom?.capacity ?? 6);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoadingRooms(true);
    setError("");
    setRooms([]);
    setRoomId(null);
    setAvailability([]);

    getTopicRooms(campusCode, { signal: controller.signal })
      .then((response: { items: Room[] }) => {
        if (!active) return;
        setRooms(response.items);
        setRoomId(response.items[0]?.id ?? null);
      })
      .catch((loadError: Error) => {
        if (active && loadError.name !== "AbortError") setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoadingRooms(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [campusCode]);

  useEffect(() => {
    if (roomId === null || !date) {
      setAvailability([]);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoadingAvailability(true);
    setError("");
    setServerResponse(null);
    getBookingAvailability(roomId, date, { signal: controller.signal })
      .then((response: { slots: AvailabilitySlot[] }) => {
        if (active) setAvailability(response.slots);
      })
      .catch((loadError: Error) => {
        if (active && loadError.name !== "AbortError") setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoadingAvailability(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [roomId, date]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRoom || !selectedStart || !selectedEnd) {
      setError("Vui lòng chọn phòng, ngày và khung giờ.");
      return;
    }
    if (selectedStart <= new Date()) {
      setError("Giờ bắt đầu phải nằm trong tương lai.");
      return;
    }
    if (!fitsAvailability) {
      setError("Khung giờ vừa chọn không còn trống. Hãy tải lại hoặc chọn giờ khác.");
      return;
    }
    if (participants < 2 || participants > maxParticipants) {
      setError(`Số người phải từ 2 đến ${maxParticipants}, phù hợp sức chứa phòng.`);
      return;
    }

    setSubmitting(true);
    setError("");
    setServerResponse(null);
    try {
      const booking = await createBooking({
        roomId: selectedRoom.id,
        startsAt: selectedStart.toISOString(),
        endsAt: selectedEnd.toISOString(),
        participantCount: participants,
      });
      navigate("/my-bookings", {
        state: { notice: `Máy chủ đã xác nhận đặt phòng #${booking.id}.` },
      });
    } catch (submitError) {
      const apiError = submitError as Error & {
        status?: number;
        code?: string;
      };
      setError(apiError.message);
      if (apiError.status) {
        setServerResponse({
          status: apiError.status,
          code: apiError.code ?? "request_failed",
        });
      }
      if (apiError.status === 409 && apiError.code === "booking_conflict") {
        try {
          const latest = await getBookingAvailability(selectedRoom.id, date);
          setAvailability(latest.slots);
        } catch {
          // Keep the original 409 visible if the follow-up refresh also fails.
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="booking-shell">
      <aside className="booking-sidebar">
        <Link className="booking-brand" to="/dashboard">
          <span className="booking-brand-mark"><Icon>school</Icon></span>
          <span><strong>UTH-SeatSense</strong><small>Đại học Giao thông Vận tải</small></span>
        </Link>
        <nav className="booking-side-nav" aria-label="Điều hướng chính">
          <Link to="/dashboard"><Icon>dashboard</Icon>Tổng quan</Link>
          <Link className="active" to="/booking" aria-current="page"><Icon>meeting_room</Icon>Đặt phòng chuyên đề</Link>
          <Link to="/my-bookings"><Icon>history</Icon>Lịch đặt</Link>
        </nav>
      </aside>

      <div className="booking-workspace">
        <header className="booking-topbar">
          <span className="booking-topbar-user">Đang đặt với tài khoản: {user?.display_name || user?.email}</span>
          <Link className="booking-portal" to="/my-bookings">Lịch đặt của tôi</Link>
        </header>

        <main className="booking-content">
          <header className="booking-page-heading">
            <label className="booking-campus-select">
              <span>Cơ sở</span>
              <select value={campusCode} onChange={(event) => setCampusCode(event.target.value)}>
                <option value="CS1">CS1</option>
                <option value="CS3">CS3</option>
              </select>
            </label>
            <h1>{campusCode} - Đặt phòng chuyên đề</h1>
            <span className="booking-room-count"><i />{rooms.length} phòng</span>
            <p>Chọn phòng và khung giờ trống. Lượt đặt chỉ được xác nhận sau khi máy chủ chấp nhận.</p>
          </header>

          <section className="booking-filter-panel" aria-label="Ngày sử dụng">
            <label className="booking-filter-label" htmlFor="booking-date"><Icon>calendar_month</Icon> Ngày sử dụng</label>
            <input id="booking-date" type="date" min={today} max={maxDate} value={date} onChange={(event) => setDate(event.target.value)} />
            <p className="booking-date-summary">{date ? formatDate(date) : "Chọn ngày"}</p>
          </section>

          {error && (
            <section
              className={serverResponse?.code === "booking_conflict" ? "booking-conflict-notice" : "booking-error"}
              role="alert"
              aria-live="assertive"
            >
              {serverResponse && (
                <strong>Máy chủ trả HTTP {serverResponse.status} · {serverResponse.code}</strong>
              )}
              <span>{error}</span>
              {serverResponse?.code === "booking_conflict" && (
                <small>Khung giờ trống đã được tải lại. Hãy chọn giờ khác.</small>
              )}
            </section>
          )}
          {loadingRooms ? (
            <p role="status">Đang tải phòng từ máy chủ…</p>
          ) : rooms.length === 0 ? (
            <section className="booking-room-card"><p>Không tìm thấy phòng chuyên đề đang hoạt động tại {campusCode}.</p></section>
          ) : (
            <div className="booking-columns">
              <section className="booking-room-list" aria-label="Danh sách phòng chuyên đề">
                {rooms.map((room) => (
                  <button
                    className={`booking-room-card booking-room-card--selectable ${room.id === roomId ? "selected" : ""}`}
                    key={room.id}
                    onClick={() => setRoomId(room.id)}
                    type="button"
                  >
                    <span className="booking-room-code"><small>MÃ PHÒNG</small><strong>{room.code}</strong></span>
                    <span className="booking-room-main">
                      <span className="booking-room-title"><strong>{room.name}</strong></span>
                      <span className="booking-room-meta">Sức chứa tối đa {room.capacity} người</span>
                      <span className="booking-room-meta">{room.location || room.building || campusCode} · {room.campus_code || campusCode}</span>
                    </span>
                  </button>
                ))}
              </section>

              <aside className="booking-reservation-panel">
                <header><Icon>event_available</Icon><h2>Thông tin lượt đặt</h2></header>
                <form onSubmit={submit}>
                  <div className="booking-selected-card">
                    <strong>{selectedRoom?.name ?? "Chọn phòng"}</strong>
                    <p>{selectedRoom?.code} · {campusCode}</p>
                    <p className="booking-date-summary"><Icon>calendar_month</Icon>{date ? formatDate(date) : "Chọn ngày"}</p>
                  </div>

                  <section className="booking-availability" aria-live="polite">
                    <strong>Khung giờ máy chủ báo còn trống</strong>
                    {loadingAvailability ? <p>Đang kiểm tra…</p> : availability.length ? (
                      <ul>{availability.map((slot) => (
                        <li key={`${slot.starts_at}-${slot.ends_at}`}>
                          {formatTime(slot.starts_at)} – {formatTime(slot.ends_at)}
                        </li>
                      ))}</ul>
                    ) : <p>Ngày này chưa có khung giờ trống.</p>}
                  </section>

                  <label className="booking-form-label">Giờ bắt đầu
                    <input type="time" step={1800} value={startTime} onChange={(event) => setStartTime(event.target.value)} required />
                  </label>
                  <label className="booking-form-label">Thời lượng
                    <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}>
                      {[30, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} phút</option>)}
                    </select>
                  </label>
                  <label className="booking-form-label">Số người tham gia
                    <small>Quy định: 2–{maxParticipants} người</small>
                    <span className="booking-number">
                      <input type="number" min={2} max={maxParticipants} value={participants} onChange={(event) => setParticipants(Number(event.target.value))} required />
                      <small>sinh viên</small>
                    </span>
                  </label>
                  <p className="booking-owner-note">Người đặt được xác định từ tài khoản đã đăng nhập: <strong>{user?.display_name || user?.email}</strong>.</p>
                  <button className="booking-submit" disabled={submitting || loadingAvailability || !fitsAvailability} type="submit">
                    <Icon>check_circle</Icon>{submitting ? "Đang gửi lên máy chủ…" : "Xác nhận đặt phòng"}
                  </button>
                </form>
              </aside>
            </div>
          )}
        </main>
        <footer className="booking-footer">UTH-SeatSense · API đặt phòng chuyên đề</footer>
      </div>
    </div>
  );
}
