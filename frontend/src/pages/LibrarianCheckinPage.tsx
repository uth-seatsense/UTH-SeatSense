import { useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";
import { librarianCheckIn } from "../services/api.js";
import { parseCheckInQr } from "../services/checkin.js";
import CountingSessionPanel from "../components/CountingSessionPanel.jsx";
import QrScanner from "../components/QrScanner.tsx";

function normalizeManualCode(value: string) {
  const compact = value.replace(/\s/g, "");
  return /^[a-z\d\s]*$/i.test(value) && compact.length <= 5
    ? compact.toUpperCase()
    : value;
}

export default function LibrarianCheckinPage() {
  const { user } = useAuth();
  const [bookingId, setBookingId] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [actualParticipantCount, setActualParticipantCount] = useState("");
  const [checkInMode, setCheckInMode] = useState<"qr" | "manual">("qr");
  const [autoSubmitOnScan, setAutoSubmitOnScan] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resultNotice, setResultNotice] = useState<"success" | "failure" | "used" | null>(null);
  const [resultMessage, setResultMessage] = useState("");
  const [scanNotice, setScanNotice] = useState("");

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

  async function verifyCheckIn(
    targetBookingIdText: string,
    targetCodeText: string,
    method: "manual" | "qr" = "manual",
  ) {
    if (busy) return;
    setBusy(true);
    setResultNotice(null);
    setResultMessage("");
    setScanNotice("");
    try {
      const targetBookingId = Number(targetBookingIdText);
      if (!Number.isSafeInteger(targetBookingId) || targetBookingId < 1) {
        throw new Error("ID lượt đặt phải là số nguyên dương.");
      }
      if (/^(?:#?UTH-PASS-)/i.test(targetCodeText.trim())) {
        throw new Error(
          "UTH-PASS là mã vé, không phải mã check-in. Hãy sao chép mã check-in trong Lịch đặt của sinh viên.",
        );
      }

      let code = targetCodeText.trim();
      if (code.startsWith("{")) {
        try {
          const qrPayload = JSON.parse(code);
          if (qrPayload.booking_id && qrPayload.qr_token) {
            if (targetBookingId !== Number(qrPayload.booking_id)) {
              throw new Error("Mã lượt đặt không khớp với nội dung QR.");
            }
            code = qrPayload.qr_token;
          }
        } catch (parseError) {
          if (
            parseError instanceof Error &&
            parseError.message === "Mã lượt đặt không khớp với nội dung QR."
          ) {
            throw parseError;
          }
        }
      }

      let parsedActualCount: number | undefined;
      if (actualParticipantCount.trim() !== "") {
        const numericCount = Number(actualParticipantCount);
        if (!Number.isSafeInteger(numericCount) || numericCount < 2) {
          throw new Error("Số người thực tế phải là số nguyên từ 2 trở lên.");
        }
        parsedActualCount = numericCount;
      }

      const payload: {
        bookingId: number;
        manualCode: string;
        actualParticipantCount: number | undefined;
        method: "manual" | "qr" | undefined;
      } = {
        bookingId: targetBookingId,
        manualCode: code,
        actualParticipantCount: parsedActualCount,
        method: method === "qr" ? "qr" : undefined,
      };

      await librarianCheckIn(payload);
      setResultNotice("success");
      setResultMessage("Lượt đặt đã được xác nhận có mặt.");
      setManualCode("");
      setActualParticipantCount("");
    } catch (requestError) {
      const code = (requestError as { code?: string })?.code;
      setResultNotice(code === "checkin_already_used" ? "used" : "failure");
      setResultMessage(
        requestError instanceof Error
          ? requestError.message
          : "Không thể xác nhận check-in. Vui lòng kiểm tra lượt đặt và mã rồi thử lại.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await verifyCheckIn(bookingId, manualCode, "manual");
  }

  function handleQrScan(rawValue: string) {
    const trimmed = rawValue.trim();
    setResultNotice(null);
    try {
      const parsed = parseCheckInQr(trimmed);
      const scannedId = String(parsed.bookingId);
      setBookingId(scannedId);
      setManualCode(parsed.qrToken);
      if (autoSubmitOnScan) {
        void verifyCheckIn(scannedId, parsed.qrToken, "qr");
      } else {
        setCheckInMode("manual");
        setScanNotice(
          `Đã điền ID lượt đặt #${parsed.bookingId} và mã xác nhận từ QR. Kiểm tra lại thông tin rồi bấm "Xác minh check-in".`,
        );
      }
    } catch {
      setManualCode(trimmed);
      if (autoSubmitOnScan) {
        if (bookingId.trim() !== "") {
          void verifyCheckIn(bookingId, trimmed, "qr");
        } else {
          setResultMessage("Không đọc được QR hợp lệ. Hãy quét lại mã hoặc nhập mã check-in 5 ký tự.");
          setResultNotice("failure");
        }
      } else {
        setCheckInMode("manual");
        setScanNotice("Đã điền nội dung quét vào ô Mã QR hoặc mã dự phòng.");
      }
    }
  }

  return (
    <main className="feature-page librarian-checkin-page librarian-checkin-page--desk">
      <header className="feature-heading">
        <h1>Check-in QR &amp; xác minh thủ công</h1>
      </header>
      <div className="librarian-checkin-grid">
        <section className={`feature-panel lc-desk-panel${checkInMode === "qr" ? " lc-desk-panel--qr" : ""}`}>
          <div className="lc-desk-titlebar">
            <div>
              <h2>Đọc vé &amp; xác minh</h2>
            </div>
          </div>

          <div className="lc-checkin-mode-switch" role="group" aria-label="Chọn cách check-in">
            <button
              type="button"
              aria-pressed={checkInMode === "qr"}
              onClick={() => { setCheckInMode("qr"); setScanNotice(""); setActualParticipantCount(""); }}
            >
              Quét QR
            </button>
            <button
              type="button"
              aria-pressed={checkInMode === "manual"}
              onClick={() => { setCheckInMode("manual"); setScanNotice(""); }}
            >
              Check-in thủ công
            </button>
          </div>

          {checkInMode === "qr" && <>
          <div className="librarian-qr-section">
            <div className="lc-desk-section-title">
              <span className="material-symbols-outlined" aria-hidden="true">qr_code_scanner</span>
              <strong>Quét vé bằng camera</strong>
            </div>
            <label className="librarian-qr-toggle">
              <input
                checked={autoSubmitOnScan}
                onChange={(event) => setAutoSubmitOnScan(event.target.checked)}
                type="checkbox"
              />
              <span>
                Tự động xác nhận ngay khi quét QR{" "}
                <small>(bỏ chọn nếu muốn điền vào ô để kiểm tra trước)</small>
              </span>
            </label>
            <QrScanner
              buttonLabel="Quét QR bằng camera"
              disabled={busy}
              helperText={
                autoSubmitOnScan
                  ? "Chế độ tự động: quét được mã sẽ tự điền ID + mã và xác nhận check-in ngay."
                  : "Chế độ kiểm tra trước: quét được mã sẽ điền ID lượt đặt và mã vào các ô bên dưới để thủ thư bấm xác nhận."
              }
              onScan={handleQrScan}
            />
          </div>

          {scanNotice && (
            <p className="feedback feedback--info" role="status">
              {scanNotice}
            </p>
          )}
          </>}

          {checkInMode === "manual" && <>
          <form className="feature-form lc-manual-form" onSubmit={submit}>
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
              <span>Mã QR hoặc mã dự phòng</span>
              <textarea
                autoComplete="off"
                aria-describedby="librarian-confirmation-help"
                onChange={(event) =>
                  setManualCode(normalizeManualCode(event.target.value))
                }
                placeholder="Quét QR hoặc nhập mã dự phòng 5 ký tự"
                required
                rows={3}
                value={manualCode}
              />
            </label>
            <label className="form-field">
              <span>Số người thực tế (tùy chọn)</span>
              <input
                autoComplete="off"
                inputMode="numeric"
                max="500"
                min="2"
                onChange={(event) => setActualParticipantCount(event.target.value)}
                placeholder="Để trống nếu giữ nguyên theo lượt đặt"
                type="number"
                value={actualParticipantCount}
              />
            </label>
            <p id="librarian-confirmation-help">
              Khi không quét được QR, đối chiếu mã phòng và ID lượt đặt trên vé
              của sinh viên, rồi nhập mã dự phòng 5 ký tự. Không dùng mã vé
              UTH-PASS thay cho mã check-in.
            </p>
            <button
              className="button button--primary"
              disabled={busy || !bookingId || !manualCode.trim()}
              type="submit"
            >
              {busy ? "Đang xác minh…" : "Xác minh check-in"}
            </button>
          </form>
          </>}
          {checkInMode === "manual" && <CountingSessionPanel />}
        </section>
        <aside className="librarian-checkin-guide lc-desk-guide">
          <span className="material-symbols-outlined" aria-hidden="true">
            qr_code_2
          </span>
          <p className="eyebrow">QUY TRÌNH CHECK-IN</p>
          <h2>
            Đúng lượt đặt.
            <br />
            Đúng người sử dụng.
          </h2>
          <ol>
            <li>Yêu cầu sinh viên mở lượt đặt trong lịch cá nhân để hiện mã QR.</li>
            <li>
              Bấm <strong>Quét QR bằng camera</strong> để tự động check-in ngay, hoặc bỏ chọn tự động để điền ID &amp; mã vào ô kiểm tra trước.
            </li>
            <li>
              Nếu không quét được QR, nhập thủ công ID lượt đặt, mã xác nhận và số người thực tế (nếu khác lượt đặt) rồi bấm xác minh.
            </li>
          </ol>
          <p>
            Ca đặt trước: check-in trong 15 phút kể từ giờ bắt đầu ca. Ca nhận thêm: check-in trong 15 phút kể từ lúc đặt. Mã chỉ dùng một lần; ID lượt đặt không phải mã phòng.
          </p>
        </aside>
      </div>
      {resultNotice && (
        <div
          className="lc-checkin-notice-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setResultNotice(null);
          }}
        >
          <section
            className={`lc-checkin-notice lc-checkin-notice--${resultNotice}`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="librarian-checkin-notice-title"
          >
            <button
              type="button"
              className="lc-checkin-notice-close"
              aria-label="Đóng thông báo"
              onClick={() => setResultNotice(null)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
            <div className="lc-checkin-notice-icon" aria-hidden="true">
              <span className="material-symbols-outlined">
                {resultNotice === "success" ? "check" : resultNotice === "used" ? "warning" : "close"}
              </span>
            </div>
            <h2 id="librarian-checkin-notice-title">
              {resultNotice === "success" ? "Check-in thành công" : resultNotice === "used" ? "Mã này đã được sử dụng" : "Check-in thất bại"}
            </h2>
            <p>{resultMessage}</p>
            <button className="lc-checkin-notice-confirm" type="button" onClick={() => setResultNotice(null)}>
              Đóng
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
