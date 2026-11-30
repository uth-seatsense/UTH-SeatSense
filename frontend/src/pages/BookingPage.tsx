import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import TimeSlotPicker from "../components/TimeSlotPicker";
import {
  createBooking,
  getBookableRooms,
  getBookingAvailability,
  type AvailabilitySlot,
  type BookingRoom,
} from "../services/bookingApi";

const CANDIDATE_STARTS = Array.from({ length: 27 }, (_, index) => {
  const minuteOfDay = 7 * 60 + 30 + index * 30;
  return `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(minuteOfDay % 60).padStart(2, "0")}`;
});

function toDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localDateTime(date: string, time: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

function formatDate(date: string) {
  if (!date) return "Chọn ngày";
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00`));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function Icon({ children }: { children: string }) {
  return <span className="material-symbols-outlined" aria-hidden="true">{children}</span>;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";
}

export default function BookingPage() {
  const { user } = useAuth() as {
    user: { display_name?: string; email?: string } | null;
  };
  const today = toDateInputValue(new Date());
  const maxDate = toDateInputValue(new Date(Date.now() + 7 * 86_400_000));
  const [campus, setCampus] = useState("CS1");
  const [date, setDate] = useState(today);
  const [rooms, setRooms] = useState<BookingRoom[]>([]);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [startTime, setStartTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [participants, setParticipants] = useState(2);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitErrorCode, setSubmitErrorCode] = useState("");
  const [success, setSuccess] = useState("");

  const selectedRoom = rooms.find((room) => room.id === roomId) ?? null;
  const selectedStart = date && startTime ? localDateTime(date, startTime) : null;
  const selectedEnd = selectedStart ? new Date(selectedStart.getTime() + durationMinutes * 60_000) : null;
  const maxParticipants = Math.min(6, selectedRoom?.capacity ?? 6);

  const timeSlots = useMemo(() => CANDIDATE_STARTS.map((start) => {
    const startsAt = localDateTime(date, start);
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
    const end = `${String(endsAt.getHours()).padStart(2, "0")}:${String(endsAt.getMinutes()).padStart(2, "0")}`;
    const withinPolicy = startsAt > new Date() && startsAt <= new Date(Date.now() + 7 * 86_400_000) && end <= "21:00";
    const inAvailableWindow = availability.some((slot) =>
      startsAt >= new Date(slot.starts_at) && endsAt <= new Date(slot.ends_at),
    );
    return { start, end, available: withinPolicy && inAvailableWindow };
  }), [availability, date, durationMinutes]);
  const selectedSlotAvailable = timeSlots.some((slot) => slot.start === startTime && slot.available);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoadingRooms(true);
    setLoadError("");
    setRooms([]);
    setRoomId(null);
    setAvailability([]);
    setStartTime("");

    getBookableRooms(campus, controller.signal)
      .then((items) => {
        if (!active) return;
        const topicRooms = items.filter((room) => room.is_active && room.room_type === "topic_room");
        setRooms(topicRooms);
        setRoomId(topicRooms[0]?.id ?? null);
      })
      .catch((error: unknown) => {
        if (active && (error as Error)?.name !== "AbortError") setLoadError(getErrorMessage(error));
      })
      .finally(() => { if (active) setLoadingRooms(false); });

    return () => { active = false; controller.abort(); };
  }, [campus, retryCount]);

  useEffect(() => {
    if (roomId === null || !date) {
      setAvailability([]);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoadingAvailability(true);
    setLoadError("");
    setAvailability([]);
    setStartTime("");
    getBookingAvailability(roomId, date, controller.signal)
      .then((response) => { if (active) setAvailability(response.slots); })
      .catch((error: unknown) => {
        if (active && (error as Error)?.name !== "AbortError") setLoadError(getErrorMessage(error));
      })
      .finally(() => { if (active) setLoadingAvailability(false); });
    return () => { active = false; controller.abort(); };
  }, [roomId, date, retryCount]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setSubmitErrorCode("");
    setSuccess("");
    if (!selectedRoom || !selectedStart || !selectedEnd || !selectedSlotAvailable) {
      setSubmitError("Vui lòng chọn phòng và khung giờ còn trống.");
      return;
    }
    if (participants < 2 || participants > maxParticipants) {
      setSubmitError(`Số người phải từ 2 đến ${maxParticipants}, phù hợp sức chứa phòng.`);
      return;
    }

    setSubmitting(true);
    try {
      const booking = await createBooking({
        roomId: selectedRoom.id,
        startsAt: selectedStart.toISOString(),
        endsAt: selectedEnd.toISOString(),
        participantCount: participants,
      });
      setSuccess(`Đặt phòng thành công · Mã lượt đặt #${booking.id} · ${selectedRoom.name}, ${formatDate(date)}, ${startTime}–${timeSlots.find((slot) => slot.start === startTime)?.end}.`);
    } catch (error) {
      setSubmitError(getErrorMessage(error));
      const code = (error as { code?: string })?.code ?? "";
      setSubmitErrorCode(code);
      if (code === "booking_conflict") {
        try {
          const latest = await getBookingAvailability(selectedRoom.id, date);
          setAvailability(latest.slots);
        } catch {
          // Keep the conflict visible if refreshing availability also fails.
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

        <main className="booking-content booking-content--reservation">
          <header className="booking-page-heading">
            <label className="booking-campus-select">
              <span>Cơ sở</span>
              <select aria-label="Cơ sở" value={campus} onChange={(event) => setCampus(event.target.value)}>
                <option value="CS1">CS1</option>
                <option value="CS3">CS3</option>
              </select>
            </label>
            <h1>{campus} - Đặt &amp; Quản lý Phòng Chuyên Đề</h1>
            <span className="booking-room-count"><i />{rooms.length} phòng</span>
            <p>Khu vực phòng học nhóm và nghiên cứu chuyên đề. Chọn ngày, phòng và khung giờ còn trống để gửi yêu cầu đặt phòng.</p>
          </header>

          <section className="booking-filter-panel" aria-label="Lọc theo ngày sử dụng">
            <label className="booking-filter-label" htmlFor="booking-date"><Icon>calendar_month</Icon> Ngày sử dụng</label>
            <input id="booking-date" type="date" min={today} max={maxDate} value={date} onChange={(event) => { setStartTime(""); setAvailability([]); setDate(event.target.value); setSuccess(""); setSubmitError(""); setSubmitErrorCode(""); }} />
            <p className="booking-date-summary">{formatDate(date)}</p>
          </section>

          {loadError && <div className="booking-error" role="alert"><span>{loadError} Vui lòng kiểm tra kết nối và thử lại.</span><button type="button" onClick={() => setRetryCount((count) => count + 1)}>Thử lại</button></div>}
          {submitError && <p className={submitErrorCode === "booking_conflict" ? "booking-conflict-notice" : "booking-error"} role="alert">{submitError}</p>}
          {success && <p className="booking-success" role="status">{success} <Link to="/my-bookings">Xem lịch đặt</Link></p>}

          {loadingRooms ? <p className="booking-state" role="status">Đang tải danh sách phòng…</p> : !loadError && rooms.length === 0 ? (
            <section className="booking-empty" role="status">Cơ sở {campus} hiện chưa có phòng chuyên đề khả dụng.</section>
          ) : !loadError && (
            <div className="booking-columns">
              <section className="booking-room-list" aria-label="Danh sách phòng chuyên đề">
                <h2>Chọn phòng chuyên đề <span>{rooms.length} phòng</span></h2>
                <div className="booking-room-options" role="group" aria-label="Chọn một trong các phòng chuyên đề">
                  {rooms.map((room, index) => (
                    <button
                      key={room.id}
                      type="button"
                      aria-pressed={room.id === roomId}
                      className={`booking-room-option${room.id === roomId ? " selected" : ""}`}
                      onClick={() => { setStartTime(""); setAvailability([]); setRoomId(room.id); setSubmitError(""); setSubmitErrorCode(""); setSuccess(""); }}
                    >
                      <span className={`booking-room-code${index % 2 ? " blue" : ""}`}><small>MÃ PHÒNG</small><strong>{room.code}</strong></span>
                      <span className="booking-room-option-details">
                        <strong>{room.name}</strong>
                        <small>{room.location || room.building || campus} · Cơ sở {room.campus_code || campus}</small>
                        <small>Sức chứa tối đa: {room.capacity} người</small>
                      </span>
                      <span className="booking-room-option-check">{room.id === roomId ? "Đang chọn ✓" : "Chọn phòng"}</span>
                    </button>
                  ))}
                </div>
                {selectedRoom && <section className="booking-slot-section booking-selected-availability" aria-label={`Khung giờ còn trống ${selectedRoom.name}`}>
                  <div className="booking-slot-heading"><strong>Khung giờ trống · {selectedRoom.name} ({date.split("-").reverse().join("/")})</strong><span>{startTime ? `Đang chọn: ${startTime}` : "Bấm vào khung giờ để chọn"}</span></div>
                  <TimeSlotPicker
                    slots={timeSlots}
                    value={startTime}
                    onChange={(value) => { setStartTime(value); setSubmitError(""); setSubmitErrorCode(""); setSuccess(""); }}
                    loading={loadingAvailability}
                  />
                </section>}
              </section>

              <aside className="booking-reservation-panel">
                <header><Icon>event_available</Icon><h2>Thông tin lượt đặt</h2></header>
                <form onSubmit={submit}>
                  <div className="booking-selected-card">
                    <strong>{selectedRoom?.name ?? "Chọn phòng"}</strong>
                    <p>{selectedRoom?.code} · {campus}</p>
                    <p className="booking-date-summary"><Icon>calendar_month</Icon>{formatDate(date)}</p>
                    {startTime && selectedStart && selectedEnd && <p>{formatDate(date)} · {formatTime(selectedStart.toISOString())}–{formatTime(selectedEnd.toISOString())} ({durationMinutes} phút)</p>}
                  </div>
                  <p className="booking-form-hint">Giờ bắt đầu: chọn khung còn trống ở danh sách bên cạnh.</p>
                  <label className="booking-form-label">Thời lượng
                    <select aria-label="Thời lượng" value={durationMinutes} onChange={(event) => {
                      const nextDuration = Number(event.target.value);
                      if (startTime) {
                        const nextStart = localDateTime(date, startTime);
                        const nextEnd = new Date(nextStart.getTime() + nextDuration * 60_000);
                        const endTime = `${String(nextEnd.getHours()).padStart(2, "0")}:${String(nextEnd.getMinutes()).padStart(2, "0")}`;
                        const stillFits = endTime <= "21:00" && availability.some((slot) =>
                          nextStart >= new Date(slot.starts_at) && nextEnd <= new Date(slot.ends_at),
                        );
                        if (!stillFits) setStartTime("");
                      }
                      setDurationMinutes(nextDuration);
                      setSubmitError("");
                      setSubmitErrorCode("");
                      setSuccess("");
                    }}>
                      {[30, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} phút</option>)}
                    </select>
                  </label>
                  <label className="booking-form-label">Số người tham gia
                    <small>Quy định: 2–{maxParticipants} người</small>
                    <span className="booking-number">
                      <input aria-label="Số người tham gia" type="number" min={2} max={maxParticipants} value={participants} onChange={(event) => setParticipants(Number(event.target.value))} required />
                      <small>sinh viên</small>
                    </span>
                  </label>
                  <p className="booking-policy">Thời lượng 30–120 phút · Đặt trước tối đa 7 ngày · Tối đa một lượt/người/ngày · Cách lượt kế tiếp 15 phút.</p>
                  <button className="booking-submit" disabled={submitting || loadingAvailability || !selectedSlotAvailable} type="submit">
                    <Icon>check_circle</Icon>{submitting ? "Đang gửi đặt phòng…" : "Xác nhận đặt phòng"}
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
