import { useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";
import { librarianCheckIn } from "../services/api.js";
import CountingSessionPanel from "../components/CountingSessionPanel.jsx";

function formatTime(value: string) {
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
  const [result, setResult] = useState<{ booking_id: number; checked_in_at: string } | null>(null);

  if (!isStaffRole(user?.role)) {
    return (
      <main className="feature-page feature-page--narrow">
        <section className="feature-panel">
          <h1>Chỉ dành cho nhân viên thư viện</h1>
          <p>Tài khoản hiện tại không có quyền xác minh check-in thủ công.</p>
        </section>
      </main>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      if (!Number.isSafeInteger(Number(bookingId)) || Number(bookingId) < 1) {
        throw new Error("ID lượt đặt phải là số nguyên dương.");
      }
      if (/^(?:#?UTH-PASS-)/i.test(manualCode.trim())) {
        throw new Error("UTH-PASS là mã vé, không phải mã check-in. Hãy sao chép mã check-in trong Lịch đặt của sinh viên.");
      }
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
          if (parseError instanceof Error && parseError.message === "Mã lượt đặt không khớp với nội dung QR.") throw parseError;
        }
      }
      const response = await librarianCheckIn({
        bookingId: Number(bookingId),
        manualCode: code,
      });
      setResult(response);
      setManualCode("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không xác minh được mã check-in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="feature-page librarian-checkin-page">
      <header className="feature-heading">
        <p className="eyebrow">Dành cho thủ thư và quản trị viên</p>
        <h1>Xác minh check-in thủ công</h1>
        <p>Nhập ID lượt đặt (không phải mã phòng) và mã xác nhận do sinh viên cung cấp trong lịch đặt để xác nhận sinh viên đã đến nhận phòng.</p>
      </header>
      <div className="librarian-checkin-grid">
      <section className="feature-panel">
        <h2>Tiếp nhận sinh viên</h2>
        <p>Đối chiếu lượt đặt trước khi xác minh.</p>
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
            <span>Mã xác nhận nhận phòng</span>
            <textarea
              autoComplete="off"
              aria-describedby="librarian-confirmation-help"
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="Nhập mã do sinh viên cung cấp trong lịch đặt"
              required
              rows={3}
              value={manualCode}
            />
          </label>
          <p id="librarian-confirmation-help">Yêu cầu sinh viên mở Lịch đặt, chọn lượt đặt và bấm “Sao chép mã check-in”. Dán mã đó vào đây, không nhập UTH-PASS. Nếu dùng mã QR, hãy dán nội dung đọc được từ mã, không phải ảnh QR.</p>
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
      <aside className="librarian-checkin-guide">
        <span className="material-symbols-outlined" aria-hidden="true">qr_code_2</span>
        <p className="eyebrow">QUY TRÌNH CHECK-IN</p>
        <h2>Đúng lượt đặt.<br />Đúng người sử dụng.</h2>
        <ol>
          <li>Yêu cầu sinh viên mở lượt đặt trong lịch cá nhân.</li>
          <li>Nhập ID lượt đặt và mã xác nhận nhận phòng do sinh viên cung cấp.</li>
          <li>Xác minh và chờ thông báo thành công từ hệ thống.</li>
        </ol>
        <p>Mã chỉ dùng một lần, trong 15 phút từ giờ bắt đầu lượt đặt. ID lượt đặt không phải mã phòng.</p>
      </aside>
      </div>
      <CountingSessionPanel />
    </main>
  );
}
