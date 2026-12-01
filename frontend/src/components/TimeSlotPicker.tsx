type TimeSlot = { start: string; end: string; available: boolean };

export default function TimeSlotPicker({
  slots,
  value,
  onChange,
  loading = false,
}: {
  slots: TimeSlot[];
  value: string;
  onChange: (start: string) => void;
  loading?: boolean;
}) {
  if (loading) return <p className="booking-state" role="status">Đang kiểm tra khung giờ…</p>;
  if (!slots.some((slot) => slot.available)) {
    return <p className="booking-state" role="status">Không còn khung giờ phù hợp trong ngày đã chọn.</p>;
  }

  return (
    <div className="booking-time-grid" role="group" aria-label="Khung giờ bắt đầu">
      {slots.map((slot) => (
        <button
          key={slot.start}
          type="button"
          className={`booking-time-option${value === slot.start ? " selected" : ""}`}
          disabled={!slot.available}
          aria-pressed={value === slot.start}
          aria-label={`${slot.start} đến ${slot.end}${slot.available ? " còn trống" : " không khả dụng"}`}
          onClick={() => onChange(slot.start)}
        >
          {slot.start} – {slot.end}
          <small>{slot.available ? (value === slot.start ? "Đang chọn" : "Còn trống") : "Không khả dụng"}</small>
        </button>
      ))}
    </div>
  );
}
