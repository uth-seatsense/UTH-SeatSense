import { useEffect, useState } from "react";
import { getRoomBusyIntervals } from "../services/api.js";

type BusySlot = { starts_at: string; ends_at: string };

export default function RoomAvailability({ roomId }: { roomId: number }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<BusySlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getRoomBusyIntervals(roomId, date, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setSlots(data.busy_slots);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message || "Không tải được lịch phòng.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [roomId, date, retry]);

  return <section className="feature-panel" aria-label="Lịch phòng đã đặt">
    <h2>Lịch phòng đã đặt</h2>
    <label className="form-field"><span>Ngày xem lịch (UTC)</span>
      <input type="date" required value={date} onChange={(event) => {
        if (event.target.value && event.target.value !== date) {
          setLoading(true); setError(""); setDate(event.target.value);
        }
      }} />
    </label>
    <p>Giờ dưới đây theo UTC, đã bao gồm khoảng đệm giữa các lượt đặt.</p>
    {loading ? <p role="status">Đang tải lịch phòng…</p> : error
      ? <p role="alert">{error}</p>
      : slots.length ? <ul>{slots.map((slot) => <li key={slot.starts_at}>
        {new Intl.DateTimeFormat("vi-VN", { timeStyle: "short", timeZone: "UTC" }).format(new Date(slot.starts_at))}
        {" – "}
        {new Intl.DateTimeFormat("vi-VN", { timeStyle: "short", timeZone: "UTC" }).format(new Date(slot.ends_at))}
      </li>)}</ul> : <p>Không có khung giờ đã đặt trong ngày.</p>}
    <button className="button button--quiet" type="button" disabled={loading} onClick={() => {
      setLoading(true); setError(""); setRetry((value) => value + 1);
    }}>Tải lại lịch phòng</button>
  </section>;
}
