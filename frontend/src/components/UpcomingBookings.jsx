import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getPersonalDashboard } from "../services/profileApi.js";

export default function UpcomingBookings() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getPersonalDashboard({ signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setItems(result.upcoming);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, []);
  if (error)
    return (
      <p className="dash-alert" role="alert">
        Không thể tải lịch sắp tới: {error}
      </p>
    );
  if (!items) return <p role="status">Đang tải lịch sắp tới...</p>;
  if (!items.length)
    return (
      <div className="dash-booking-empty">
        <strong>Chưa có lượt đặt sắp tới</strong>
        <p>Chọn phòng và khung giờ phù hợp để tạo lượt đặt mới.</p>
        <Link to="/booking" className="dash-primary-link">
          Đặt phòng học
        </Link>
      </div>
    );
  return (
    <div className="dash-upcoming-list">
      {items.map((item) => (
        <article key={item.id}>
          <strong>{item.room.name}</strong>
          <p>
            {new Intl.DateTimeFormat("vi-VN", {
              dateStyle: "short",
              timeStyle: "short",
              timeZone: "Asia/Ho_Chi_Minh",
            }).format(new Date(item.starts_at))}
          </p>
          <Link to="/my-bookings" state={{ bookingId: item.id }}>
            Xem lượt đặt #{item.id} →
          </Link>
        </article>
      ))}
    </div>
  );
}
