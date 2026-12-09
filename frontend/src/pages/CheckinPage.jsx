import { useState } from "react";
import QrScanner from "../components/QrScanner.tsx";
import { checkIn } from "../services/api.js";
import { parseCheckInQr } from "../services/checkin.js";

export default function CheckinPage() {
  const [qrValue, setQrValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function performCheckIn(rawValue) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const payload = parseCheckInQr(rawValue.trim());
      const checkedIn = await checkIn(payload);
      setResult(checkedIn);
      setQrValue("");
    } catch (checkinError) {
      setError(checkinError.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCheckIn(event) {
    event.preventDefault();
    if (busy) return;
    await performCheckIn(qrValue);
  }

  function handleQrScan(rawValue) {
    setQrValue(rawValue);
    if (!busy) {
      void performCheckIn(rawValue);
    }
  }

  return (
    <main className="feature-page feature-page--narrow">
      <header className="feature-heading">
        <p className="eyebrow">Xác nhận lượt đặt</p>
        <h1>Check-in bằng QR</h1>
        <p>
          Quét mã QR của lượt đặt trên SeatSense hoặc dán nội dung QR do ứng
          dụng tạo. Mã chỉ dùng một lần và chỉ có hiệu lực trong khung giờ
          check-in.
        </p>
      </header>

      <section className="feature-panel feature-form">
        <QrScanner
          buttonLabel="Quét bằng camera"
          disabled={busy}
          helperText="Hệ thống sẽ tự động xác nhận check-in ngay khi đọc được mã QR hợp lệ."
          onScan={handleQrScan}
        />
        <form className="feature-form" onSubmit={submitCheckIn}>
          <label className="form-field">
            <span>Nội dung mã QR</span>
            <textarea
              autoComplete="off"
              onChange={(event) => setQrValue(event.target.value)}
              placeholder='{"booking_id":123,"qr_token":"..."}'
              required
              rows={4}
              value={qrValue}
            />
          </label>
          {error && (
            <p className="feedback feedback--error" role="alert">
              {error}
            </p>
          )}
          {result && (
            <p className="feedback feedback--success" role="status">
              Check-in thành công cho lượt đặt #{result.booking_id} lúc{" "}
              {new Intl.DateTimeFormat("vi-VN", {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(result.checked_in_at))}
              .
            </p>
          )}
          <button
            className="button button--primary"
            disabled={busy || qrValue.trim() === ""}
            type="submit"
          >
            {busy ? "Đang xác nhận..." : "Xác nhận check-in"}
          </button>
        </form>
      </section>
    </main>
  );
}
