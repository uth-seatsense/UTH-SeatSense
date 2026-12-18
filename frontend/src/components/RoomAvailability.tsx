import { useEffect, useState } from "react";
import { getRoomBusyIntervals } from "../services/api.js";
import {
  BOOKING_SLOT_DURATION_MINUTES,
  BOOKING_SLOT_STARTS,
  getBookingAvailability,
  type AvailabilitySlot,
} from "../services/bookingApi";

type BusySlot = { starts_at: string; ends_at: string };

type RoomAvailabilityProps = {
  roomId: number;
  selectedDate?: string;
  timeZone?: string;
  showFullDaySchedule?: boolean;
};

function getStudentBookingSlots(date: string) {
  return BOOKING_SLOT_STARTS.map((start) => {
    const startsAt = new Date(`${date}T${start}:00+07:00`);
    const endsAt = new Date(
      startsAt.getTime() + BOOKING_SLOT_DURATION_MINUTES * 60_000,
    );
    const end = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(endsAt);
    return { start, end, startsAt, endsAt };
  });
}

export default function RoomAvailability({
  roomId,
  selectedDate,
  timeZone = "UTC",
  showFullDaySchedule = false,
}: RoomAvailabilityProps) {
  const [localDate, setLocalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const date = selectedDate ?? localDate;
  const [slots, setSlots] = useState<BusySlot[]>([]);
  const [availableSlots, setAvailableSlots] = useState<AvailabilitySlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const scheduleSlots = showFullDaySchedule ? getStudentBookingSlots(date) : [];

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      getRoomBusyIntervals(roomId, date, { signal: controller.signal }),
      showFullDaySchedule
        ? getBookingAvailability(roomId, date, controller.signal)
        : Promise.resolve({ slots: [] }),
    ])
      .then(([busyData, availabilityData]) => {
        if (controller.signal.aborted) return;
        setSlots(busyData.busy_slots);
        setAvailableSlots(availabilityData.slots);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message || "Không tải được lịch phòng.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [roomId, date, retry, showFullDaySchedule]);

  return <section className="feature-panel" aria-label="Lịch phòng đã đặt">
    {!showFullDaySchedule && <h2>Lịch phòng đã đặt</h2>}
    {selectedDate ? (
      !showFullDaySchedule && (
        <p>Ngày xem lịch: {selectedDate.split("-").reverse().join("/")}</p>
      )
    ) : (
      <label className="form-field"><span>Ngày xem lịch (UTC)</span>
        <input type="date" required value={date} onChange={(event) => {
          if (event.target.value && event.target.value !== date) {
            setLoading(true);
            setError("");
            setLocalDate(event.target.value);
          }
        }} />
      </label>
    )}
    {!showFullDaySchedule && (
      <p>Khung giờ dưới đây đang được sử dụng, hiển thị theo {timeZone === "UTC" ? "UTC" : "giờ Việt Nam"}.</p>
    )}
    {showFullDaySchedule && (
      <div className="room-availability-day" aria-busy={loading}>
        <div className="fp-slot-heading">
        <strong>Khung giờ {date.split("-").reverse().join("/")}</strong>
        </div>
        <div className="fp-slots librarian-booking-slots" role="group" aria-label={`Khung giờ phòng ${roomId}`}>
          {scheduleSlots.map((slot) => {
            const isBooked = slots.some(
              (busySlot) =>
                new Date(busySlot.starts_at).getTime() < slot.endsAt.getTime() &&
                new Date(busySlot.ends_at).getTime() > slot.startsAt.getTime(),
            );
            const isAvailable = !isBooked && availableSlots.some(
              (availableSlot) =>
                new Date(availableSlot.starts_at).getTime() <= slot.startsAt.getTime() &&
                new Date(availableSlot.ends_at).getTime() >= slot.endsAt.getTime(),
            );
            const status = isBooked
              ? "Đã đặt"
              : isAvailable
                ? "Còn trống"
                : "Không khả dụng";
            return (
              <button
                key={slot.start}
                type="button"
                disabled
                className={
                  isAvailable
                    ? "librarian-slot--available"
                    : isBooked
                      ? "librarian-slot--booked"
                      : ""
                }
                aria-label={`${slot.start} đến ${slot.end}: ${status}`}
              >
                <strong>{slot.start} - {slot.end}</strong>
                <small>{loading ? "Đang tải" : error ? "Không thể kiểm tra" : status}</small>
              </button>
            );
          })}
        </div>
      </div>
    )}
    {error ? (
      <p role="alert">{error}</p>
    ) : showFullDaySchedule ? null : loading ? (
      <p role="status">Đang tải lịch phòng…</p>
    ) : slots.length ? (
      <ul>{slots.map((slot) => <li key={slot.starts_at}>
        {new Intl.DateTimeFormat("vi-VN", { timeStyle: "short", timeZone }).format(new Date(slot.starts_at))}
        {" – "}
        {new Intl.DateTimeFormat("vi-VN", { timeStyle: "short", timeZone }).format(new Date(slot.ends_at))}
      </li>)}</ul>
    ) : (
      <p>Không có khung giờ đã đặt trong ngày.</p>
    )}
    <button className="button button--quiet" type="button" disabled={loading} onClick={() => {
      setLoading(true); setError(""); setRetry((value) => value + 1);
    }}>Tải lại lịch phòng</button>
  </section>;
}
