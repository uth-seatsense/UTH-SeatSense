import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { librarianCheckIn } from "../services/api.js";
import CountingSessionPanel from "../components/CountingSessionPanel.jsx";

function formatTime(value) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function LibrarianCheckinPage() {
  const { user } = useAuth();
  const [bookingId, setBookingId] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  if (user?.role !== "librarian") {
    return (
      <main className="feature-page feature-page--narrow">
        <section className="feature-panel">
          <h1>Chỉ dành cho thủ thư</h1>
          <p>Tài khoản hiện tại không có quyền xác minh check-in thủ công.</p>
        </section>
      </main>
    );
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      let code = manualCode.trim();
      if (code.startsWith("{")) {
        try {
          const qrPayload = JSON.parse(code);
          if (qrPayload.booking_id && qrPayload.qr_token) {
            if (Number(bookingId) !== Number(qrPayload.booking_id)) {
              throw new Error("Mã lượt đặt không khớp với nội dung QR.");
            }
            code = qrPayload.qr_token;
          }
        } catch (parseError) {
          if (parseError.message === "Mã lượt đặt không khớp với nội dung QR.") throw parseError;
        }
      }
      const response = await librarianCheckIn({
        bookingId: Number(bookingId),
        manualCode: code,
      });
      setResult(response);
      setManualCode("");
    } catch (requestError) {
      setError(requestError.message || "Không xác minh được mã check-in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="feature-page feature-page--narrow">
      <header className="feature-heading">
        <p className="eyebrow">Dành cho thủ thư</p>
        <h1>Xác minh check-in thủ công</h1>
        <p>Nhập ID lượt đặt (không phải mã phòng) và mã check-in sinh viên cung cấp. Có thể dán nội dung QR dạng JSON; mã chỉ dùng một lần trong 15 phút từ giờ bắt đầu lượt đặt.</p>
      </header>
      <section className="feature-panel">
        <form className="feature-form" onSubmit={submit}>
          <label className="form-field">
            <span>ID lượt đặt</span>
            <input
              autoComplete="off"
              inputMode="numeric"
              min="1"
              onChange={(event) => setBookingId(event.target.value)}
              placeholder="ID # trong Lịch đặt của sinh viên"
              required
              type="number"
              value={bookingId}
            />
          </label>
          <label className="form-field">
            <span>Mã check-in hoặc nội dung QR</span>
            <textarea
              autoComplete="off"
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="Dán mã check-in hoặc nội dung QR sinh viên gửi"
              required
              rows={3}
              value={manualCode}
            />
          </label>
          {error && <p className="feedback feedback--error" role="alert">{error}</p>}
          {result && (
            <p className="feedback feedback--success" role="status">
              Đã xác minh lượt đặt #{result.booking_id} lúc {formatTime(result.checked_in_at)}.
            </p>
          )}
          <button className="button button--primary" disabled={busy || !bookingId || !manualCode.trim()} type="submit">
            {busy ? "Đang xác minh…" : "Xác minh check-in"}
          </button>
        </form>
      </section>
      <CountingSessionPanel />
    </main>
  );
}
