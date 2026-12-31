import AppSidebar from "../components/AppSidebar.tsx";
import AppTopbar from "../components/AppTopbar.tsx";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  cancelBooking,
  createCheckInFallbackCode,
  createCheckInToken,
  getBookings,
  isMockEnabled,
  returnBookingEarly,
} from "../services/api.js";
import QrCode from "../components/QrCode";
import fixtures from "../../mocks/my-bookings.json";
import "../styles/my-bookings.css";

type Booking = {
  id: number;
  status: string;
  starts_at: string;
  ends_at: string;
  booking_kind?: "first" | "follow_up";
  checkin_open_at?: string | null;
  checkin_deadline?: string | null;
  participant_count: number | null;
  cancellation_reason?: string | null;
  room: { name: string; code: string; location?: string; campus_code?: string };
};
const labels: Record<string, string> = {
  booked: "Chờ check-in",
  checked_in: "Đã check-in",
  no_show: "Không đến",
  cancelled: "Đã hủy",
  completed: "Đã hoàn thành",
};
const time = (value: string) =>
  new Date(value).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  });
const date = (value: string) =>
  new Date(value).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  });
export const canCancelBooking = (booking: Booking, now = Date.now()) =>
  (booking.status === "booked" ||
    (booking.status === "checked_in" && now < new Date(booking.starts_at).getTime())) &&
  now < new Date(booking.checkin_deadline ?? booking.starts_at).getTime();
export const cancellationUnavailableMessage = (booking: Booking, now = Date.now()) => {
  if (booking.status === "booked" && now >= new Date(booking.checkin_deadline ?? booking.starts_at).getTime()) {
    return "Đã qua hạn check-in nên lượt đặt không thể tự hủy. Nếu bạn chưa check-in, lượt sẽ được ghi nhận vắng mặt và phòng được giải phóng.";
  }
  if (booking.status === "checked_in") {
    return "Lượt này đã check-in. Chọn “Trả phòng sớm” để kết thúc lượt sử dụng.";
  }
  if (booking.status === "no_show") return "Lượt này đã quá hạn check-in và được ghi nhận vắng mặt.";
  if (booking.status === "cancelled") return "Lượt đặt này đã được hủy.";
  if (booking.status === "completed") return "Lượt đặt này đã kết thúc.";
  return "Lượt đặt này hiện không thể hủy trực tuyến. Vui lòng liên hệ thủ thư để được hỗ trợ.";
};
function Icon({ children }: { children: string }) {
  return (
    <span className="material-symbols-outlined" aria-hidden="true">
      {children}
    </span>
  );
}

export default function MyBookingsPage() {
  const location = useLocation();
  const mock = isMockEnabled();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState("all");
  const search = "";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice ?? "");
  const [confirming, setConfirming] = useState(false);
  const [returnStep, setReturnStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<{
    payload: string;
    validFrom: string;
    expiresAt: string;
    fallbackCode: string | null;
    fallbackCodeExpiresAt: string | null;
  } | null>(null);
  const [qrError, setQrError] = useState("");
  const [fallbackCodeError, setFallbackCodeError] = useState("");
  const [creatingFallbackCode, setCreatingFallbackCode] = useState(false);
  const [copyNotice, setCopyNotice] = useState("");
  const [now, setNow] = useState(Date.now());
  const [reload, setReload] = useState(0);
  const dialogRef = useRef<HTMLElement>(null);
  const mockBookings = useRef<Booking[] | null>(null);
  useEffect(() => {
    if (!confirming) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setConfirming(false);
      if (event.key !== "Tab") return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      );
      if (!buttons?.length) {
        event.preventDefault();
        return;
      }
      const first = buttons[0],
        last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [confirming, busy]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const anchor = Date.now();
    if (mock && !mockBookings.current)
      mockBookings.current = fixtures.map((item) => ({
        ...item,
        starts_at: new Date(
          anchor + item.offset_minutes * 60_000,
        ).toISOString(),
        ends_at: new Date(
          anchor + (item.offset_minutes + 120) * 60_000,
        ).toISOString(),
      }));
    const request = mock
      ? Promise.resolve(mockBookings.current!)
      : getBookings({ signal: controller.signal });
    request
      .then((items: Booking[]) => {
        if (!controller.signal.aborted) {
          setBookings(items);
          setSelectedId(
            items.find((item) => item.id === location.state?.bookingId)?.id ??
            items.find((item) => item.status === "booked")?.id ??
              items[0]?.id ??
              null,
          );
        }
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [mock, reload, location.state?.bookingId]);
  const selected = bookings.find((item) => item.id === selectedId);
  const qrEligible =
    selected?.status === "booked" &&
    new Date(selected.ends_at).getTime() > now;
  useEffect(() => {
    let active = true;
    setQr(null);
    setQrError("");
    setCopyNotice("");
    if (!selected || !qrEligible) return;
    const request = mock
      ? Promise.resolve({
          booking_id: selected.id,
          qr_token: `DEMO-ONLY-${selected.id}`,
          valid_from: selected.checkin_open_at ?? selected.starts_at,
          expires_at: selected.checkin_deadline ?? new Date(
            Math.min(
              new Date(selected.starts_at).getTime() + 15 * 60_000,
              new Date(selected.ends_at).getTime(),
            ),
          ).toISOString(),
        })
      : createCheckInToken(selected.id);
    request
      .then((token) => {
        if (active)
          setQr({
            payload: JSON.stringify({
              booking_id: token.booking_id,
              qr_token: token.qr_token,
            }),
            validFrom: token.valid_from ?? selected.starts_at,
            expiresAt: token.expires_at,
            fallbackCode: token.fallback_code ?? null,
            fallbackCodeExpiresAt: token.fallback_code_expires_at ?? null,
          });
      })
      .catch((err: Error) => {
        if (active) setQrError(err.message);
      });
    return () => {
      active = false;
    };
  }, [selected, qrEligible, mock]);
  async function handleCreateFallbackCode() {
    if (!selected || !qr || creatingFallbackCode) return;
    setCreatingFallbackCode(true);
    setFallbackCodeError("");
    setCopyNotice("");
    try {
      const code = await createCheckInFallbackCode(selected.id);
      setQr((current) =>
        current && selectedId === selected.id
          ? {
              ...current,
              fallbackCode: code.fallback_code,
              fallbackCodeExpiresAt: code.expires_at,
            }
          : current,
      );
    } catch (requestError) {
      setFallbackCodeError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể tạo mã dự phòng. Vui lòng thử lại.",
      );
    } finally {
      setCreatingFallbackCode(false);
    }
  }
  async function handleCancel() {
    if (!selected) return;
    if (!canCancelBooking(selected)) {
      setError(cancellationUnavailableMessage(selected));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!mock) await cancelBooking(selected.id);
      setBookings((items) => {
        const updated = items.map((item) =>
          item.id === selected.id ? { ...item, status: "cancelled" } : item,
        );
        if (mock) mockBookings.current = updated;
        return updated;
      });
      setNotice("Đã hủy lượt đặt thành công; quota đặt phòng trong ngày đã được hoàn trả.");
      setConfirming(false);
      window.dispatchEvent(new Event("seatsense:notifications-refresh"));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể hủy lượt đặt. Vui lòng thử lại.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function handleEarlyReturn() {
    if (!selected || selected.status !== "checked_in") return;
    if (returnStep === 1) { setReturnStep(2); return; }
    if (returnStep !== 2) return;
    setBusy(true);
    setError("");
    try {
      if (!mock) await returnBookingEarly(selected.id);
      setBookings((items) => {
        const updated = items.map((item) => item.id === selected.id ? { ...item, status: "completed" } : item);
        if (mock) mockBookings.current = updated;
        return updated;
      });
      setNotice("Đã trả phòng. Phòng hiện đã sẵn sàng cho lượt khác.");
      setReturnStep(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xác nhận trả phòng.");
    } finally { setBusy(false); }
  }
  const visible = bookings.filter(
    (item) =>
      (filter === "all" || item.status === filter) &&
      `${item.room.name} ${item.room.code}`
        .toLocaleLowerCase("vi")
        .includes(search.toLocaleLowerCase("vi")),
  );
  const qrValid = qr && new Date(qr.expiresAt).getTime() > now && qrEligible;
  const fallbackCodeValid =
    qr?.fallbackCode &&
    qr.fallbackCodeExpiresAt &&
    new Date(qr.fallbackCodeExpiresAt).getTime() > now;
  const fallbackCodeWindowOpen =
    qr &&
    now >= new Date(qr.validFrom).getTime() &&
    now < new Date(qr.expiresAt).getTime();
  return (
    <div className="mb-shell uth-app-shell">
      <AppSidebar />
      <div className="mb-workspace uth-app-workspace">
        <AppTopbar />
        <main className="mb-content">
          <div className="mb-heading">
            <div>
              <p className="mb-eyebrow">KHÔNG GIAN CỦA BẠN</p>
              <h1>Vé điện tử QR Check-in & Quản lý chỗ</h1>
              <p>
                Xem lịch đặt, nhận vé check-in và chủ động quản lý buổi học.
              </p>
            </div>
            <span className="mb-live">
              <i />
              {mock ? "Chế độ xem thử" : "Lịch đặt cá nhân"}
            </span>
          </div>
          {mock && (
            <p className="mb-demo" role="status">
              Dữ liệu minh họa · QR thử nghiệm không dùng để check-in tại phòng.
            </p>
          )}
          {notice && (
            <p className="mb-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <div className="mb-error" role="alert">
              {error}{" "}
              <button onClick={() => setReload((value) => value + 1)}>
                Tải lại
              </button>
            </div>
          )}
          {loading ? (
            <div className="mb-empty" role="status">
              Đang tải lịch đặt của bạn...
            </div>
          ) : (
            <div className="mb-columns">
              <section className="mb-ticket" aria-label="Vé điện tử">
                <header className="mb-ticket-header">
                  <Icon>confirmation_number</Icon>
                  <div>
                    <strong>VÉ ĐIỆN TỬ CHECK-IN</strong>
                    <small>
                      {selected
                        ? `Mã lượt đặt: #${selected.id}`
                        : "Chưa có vé được chọn"}
                    </small>
                  </div>
                  <span>UTH / PASS</span>
                </header>
                {selected ? (
                  <>
                    <div
                      className={`mb-ticket-status mb-status-${selected.status}`}
                    >
                      <span>
                        <i />
                        {labels[selected.status] ?? selected.status}
                      </span>
                      <small>
                        {qrEligible
                          ? "Sẵn sàng cho buổi học"
                          : "Thông tin lượt đặt"}
                      </small>
                    </div>
                    <div className="mb-ticket-details">
                      <p className="mb-eyebrow">KHÔNG GIAN HỌC NHÓM</p>
                      <h2>{selected.room.name}</h2>
                      <p className="mb-location">
                        <Icon>location_on</Icon>
                        {selected.room.location || selected.room.code} ·{" "}
                        {selected.room.campus_code || "UTH"}
                      </p>
                      <div className="mb-session">
                        <div>
                          <small>Ca đặt</small>
                          <strong>
                            {time(selected.starts_at)} –{" "}
                            {time(selected.ends_at)}
                          </strong>
                        </div>
                        <div>
                          <small>Nhóm của bạn</small>
                          <strong>
                            {selected.participant_count ?? "Chưa cập nhật"} sinh viên
                          </strong>
                          <span>Phòng học chuyên đề</span>
                        </div>
                      </div>
                    </div>
                    <div className="mb-ticket-perforation">
                      <span />
                    </div>
                    <div className="mb-ticket-body">
                      <div className="mb-qr-panel">
                        {selected.status === "cancelled" &&
                        selected.cancellation_reason ? (
                          <div className="mb-staff-cancelled" role="status">
                            <Icon>event_busy</Icon>
                            <strong>Lượt đặt đã bị thủ thư hủy</strong>
                            <p>
                              <b>Lý do hủy:</b> {selected.cancellation_reason}
                            </p>
                          </div>
                        ) : qrValid ? (
                          <QrCode value={qr.payload} />
                        ) : (
                          <div className="mb-qr-unavailable">
                            <Icon>qr_code_2</Icon>
                            <strong>
                              {qrError
                                ? "Chưa thể tải mã QR"
                                : qrEligible
                                  ? "Đang chuẩn bị mã QR..."
                                  : "Không có mã QR khả dụng"}
                            </strong>
                            <p>
                              {qrError ||
                                "QR chỉ hiển thị cho lượt đặt còn hiệu lực, chưa check-in."}
                            </p>
                          </div>
                        )}
                        <small>
                          <Icon>{mock ? "science" : "verified_user"}</Icon>
                          {mock
                            ? "QR minh họa · Không có giá trị check-in"
                            : "Mã cá nhân · Không chia sẻ với người khác"}
                        </small>
                      </div>
                      {qrValid && !mock && qr && (
                        <section className="mb-manual-checkin" aria-label="Mã check-in thủ công">
                          <p>
                            Phòng: <strong>{selected.room.code}</strong> · ID lượt
                            đặt: <strong>#{selected.id}</strong>
                          </p>
                          <div className="mb-fallback-code" aria-live="polite">
                            <span>Mã dự phòng 5 ký tự</span>
                            {fallbackCodeValid ? (
                              <>
                                <strong>{qr.fallbackCode}</strong>
                                <small>
                                  Có hiệu lực đến{" "}
                                  {time(qr.fallbackCodeExpiresAt!)}
                                </small>
                              </>
                            ) : (
                              <small>
                                {fallbackCodeWindowOpen
                                  ? "Chưa có mã đang hiệu lực. Tạo mã khi không thể quét QR."
                                  : "Mã dự phòng khả dụng trong khung giờ check-in."}
                              </small>
                            )}
                          </div>
                          {fallbackCodeError && (
                            <p className="feedback feedback--error" role="alert">
                              {fallbackCodeError}
                            </p>
                          )}
                          <button
                            type="button"
                            className="button button--primary"
                            disabled={
                              !fallbackCodeWindowOpen || creatingFallbackCode
                            }
                            onClick={handleCreateFallbackCode}
                          >
                            {creatingFallbackCode
                              ? "Đang tạo mã…"
                              : fallbackCodeValid
                                ? "Tạo mã dự phòng mới"
                                : "Tạo mã dự phòng"}
                          </button>
                          {fallbackCodeValid && (
                            <button
                              type="button"
                              className="button button--secondary"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(
                                    qr.fallbackCode!,
                                  );
                                  setCopyNotice("Đã sao chép mã dự phòng.");
                                } catch {
                                  setCopyNotice(
                                    "Không thể sao chép tự động. Hãy đọc mã này cho thủ thư.",
                                  );
                                }
                              }}
                            >
                              Sao chép mã dự phòng
                            </button>
                          )}
                          {copyNotice && <p role="status">{copyNotice}</p>}
                          <p>
                            Nếu camera không quét được, đưa mã phòng và mã dự
                            phòng này cho thủ thư; đọc ID lượt đặt nếu được yêu
                            cầu. Mã hết hạn sau 5 phút và chỉ dùng một lần.
                          </p>
                        </section>
                      )}
                      <div className="mb-scan-window">
                        <Icon>verified_user</Icon>
                        <span>
                          Khung giờ quét hợp lệ:{" "}
                          <strong>
                            {qr ? time(qr.validFrom) : time(selected.starts_at)} –{" "}
                            {qr ? time(qr.expiresAt) : "Theo thời hạn trên mã QR"}
                          </strong>
                          <small>
                            Hạn check-in do máy chủ xác định ·{" "}
                            {date(selected.starts_at)}
                          </small>
                        </span>
                      </div>
                      <div className="mb-ticket-actions">
                        {selected.status === "checked_in" && (
                          <button type="button" className="mb-cancel" onClick={() => setReturnStep(1)}>
                            <Icon>logout</Icon> Trả phòng sớm
                          </button>
                        )}
                        {canCancelBooking(selected, now) ? (
                          <>
                            <button
                              className="mb-cancel"
                              onClick={() => setConfirming(true)}
                            >
                              <Icon>cancel</Icon>Hủy đặt phòng này
                            </button>
                            <p>
                              Được phép hủy đến hạn check-in{" "}
                              <strong>
                                {time(
                                  new Date(
                                    new Date(selected.checkin_deadline ?? selected.starts_at).getTime(),
                                  ).toISOString(),
                                )}{" "}
                                · {date(selected.starts_at)}
                              </strong>
                              .
                            </p>
                          </>
                        ) : (
                          <p>
                            {cancellationUnavailableMessage(selected, now)}
                          </p>
                        )}
                      </div>
                    </div>
                    <footer className="mb-ticket-footer">
                      <Icon>info</Icon>
                      <p>
                        Đưa mã QR vào camera máy đọc tại cửa phòng. Mã chỉ dùng
                        một lần trong khung giờ check-in hợp lệ.
                      </p>
                    </footer>
                  </>
                ) : (
                  <div className="mb-empty">
                    <Icon>confirmation_number</Icon>
                    <h2>Bạn chưa có lượt đặt nào</h2>
                    <p>Chọn một không gian phù hợp cho buổi học tiếp theo.</p>
                    <Link to="/booking">Đặt phòng ngay →</Link>
                  </div>
                )}
              </section>
              <div className="mb-right">
                <section className="mb-panel">
                  <header className="mb-panel-heading">
                    <div>
                      <p className="mb-eyebrow">LỊCH CỦA BẠN</p>
                      <h2>Lịch sử đặt phòng & chỗ ngồi</h2>
                      <p>Tất cả lượt đặt không gian học tập, trong một nơi.</p>
                    </div>
                    <button
                      className="mb-refresh"
                      aria-label="Làm mới lịch đặt"
                      onClick={() => setReload((value) => value + 1)}
                    >
                      <Icon>refresh</Icon>
                    </button>
                  </header>
                  <div
                    className="mb-tabs"
                    role="group"
                    aria-label="Lọc trạng thái"
                  >
                    {[
                      ["all", "Tất cả"],
                      ["booked", "Chờ check-in"],
                      ["checked_in", "Đã check-in"],
                      ["no_show", "No-show"],
                      ["cancelled", "Đã hủy"],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        aria-pressed={filter === value}
                        className={filter === value ? "active" : ""}
                        onClick={() => setFilter(value)}
                      >
                        {label}{" "}
                        <span>
                          {
                            bookings.filter(
                              (item) =>
                                value === "all" || item.status === value,
                            ).length
                          }
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="mb-booking-list">
                    {visible.map((item) => (
                      <button
                        key={item.id}
                        className={`mb-booking-item ${selectedId === item.id ? "selected" : ""}`}
                        aria-pressed={selectedId === item.id}
                        onClick={() => {
                          setSelectedId(item.id);
                          setConfirming(false);
                        }}
                      >
                        <span className="mb-booking-icon">
                          <Icon>
                            {item.status === "booked"
                              ? "qr_code_2"
                              : "event_note"}
                          </Icon>
                        </span>
                        <span className="mb-booking-summary">
                          <strong>{item.room.name}</strong>
                          <span>
                            {date(item.starts_at)} · {time(item.starts_at)} –{" "}
                            {time(item.ends_at)} · {item.participant_count} chỗ
                          </span>
                          <small>Mã lượt đặt: #{item.id}</small>
                        </span>
                        <span className={`mb-badge mb-status-${item.status}`}>
                          {labels[item.status] ?? item.status}
                        </span>
                      </button>
                    ))}
                    {visible.length === 0 && (
                      <p className="mb-empty">Không có lượt đặt phù hợp.</p>
                    )}
                  </div>
                  <footer className="mb-list-footer">
                    <span>
                      Hiển thị {visible.length} trên tổng số {bookings.length}{" "}
                      lượt đặt
                    </span>
                    <Link to="/booking">
                      Đặt phòng mới <Icon>arrow_forward</Icon>
                    </Link>
                  </footer>
                </section>
                <section className="mb-panel mb-policy">
                  <header className="mb-panel-heading">
                    <span className="mb-policy-icon">
                      <Icon>gavel</Icon>
                    </span>
                    <div>
                      <h2>Chính sách & Quy định check-in</h2>
                      <p>Một vài lưu ý cho buổi học trọn vẹn tại UTH.</p>
                    </div>
                  </header>
                  <div className="mb-policy-grid">
                    <article>
                      <Icon>timer</Icon>
                      <h3>Check-in đúng giờ</h3>
                      <p>
                        Ca đặt trước mở check-in ở giờ bắt đầu; ca nhận thêm mở ngay khi đặt. Cả hai có hạn 15 phút theo <strong>thời hạn hiển thị trên vé</strong>.
                        Quá thời gian này, lượt đặt có thể chuyển sang no-show
                        và phòng được giải phóng.
                      </p>
                    </article>
                    <article>
                      <Icon>event_busy</Icon>
                      <h3>Chủ động hủy lịch</h3>
                      <p>
                        Bạn có thể hủy trước hạn check-in hiển thị trên vé, kể cả
                        khi đã check-in sớm nhưng ca chưa bắt đầu.
                      </p>
                    </article>
                    <article>
                      <Icon>desktop_windows</Icon>
                      <h3>Giữ gìn không gian chung</h3>
                      <p>
                        Tắt màn hình, thu dọn đồ dùng và xếp gọn ghế khi kết
                        thúc. Giữ phòng sạch sẽ cho nhóm học tiếp theo.
                      </p>
                    </article>
                    <article className="mb-help">
                      <Icon>support_agent</Icon>
                      <h3>Thủ thư luôn sẵn sàng</h3>
                      <p>
                        Gặp lỗi quét QR hoặc cần hỗ trợ lượt đặt? Hãy đến quầy
                        thủ thư tại cơ sở của bạn.
                      </p>
                      <Link to="/profile">
                        Thông tin tài khoản <Icon>arrow_outward</Icon>
                      </Link>
                    </article>
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>
        <footer className="mb-site-footer">
          <Link to="/checkin">
            Hướng dẫn Check-in QR <Icon>arrow_outward</Icon>
          </Link>
        </footer>
      </div>
      {confirming && selected && (
        <div className="mb-modal-backdrop">
          <section
            ref={dialogRef}
            className="mb-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mb-cancel-title"
          >
            <Icon>event_busy</Icon>
            <h2 id="mb-cancel-title">Hủy lượt đặt này?</h2>
            <p>
              {selected.room.name} · {time(selected.starts_at)} ·{" "}
              {date(selected.starts_at)}
            </p>
            <p>
              Phòng sẽ được giải phóng cho sinh viên khác. Bạn có thể đặt lại
              nếu vẫn còn chỗ.
            </p>
            {error && (
              <p role="alert" className="mb-error">
                {error}
              </p>
            )}
            <div>
              <button
                autoFocus
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Giữ lượt đặt
              </button>
              <button
                className="mb-cancel"
                disabled={busy}
                onClick={handleCancel}
              >
                {busy ? "Đang hủy..." : "Xác nhận hủy"}
              </button>
            </div>
          </section>
        </div>
      )}
      {returnStep > 0 && selected && (
        <div className="mb-modal-backdrop">
          <section className="mb-modal" role="dialog" aria-modal="true" aria-labelledby="mb-return-title">
            <Icon>logout</Icon>
            <h2 id="mb-return-title">{returnStep === 1 ? "Bạn muốn trả phòng trước giờ hết ca?" : "Xác nhận trả phòng ngay?"}</h2>
            <p>Phòng sẽ được mở cho sinh viên khác ngay sau khi xác nhận.</p>
            {returnStep === 2 && <p>Hành động này kết thúc lượt sử dụng và không thể hoàn tác.</p>}
            {error && <p role="alert" className="mb-error">{error}</p>}
            <div>
              <button disabled={busy} onClick={() => setReturnStep(0)}>Quay lại</button>
              <button className="mb-cancel" disabled={busy} onClick={handleEarlyReturn}>
                {busy ? "Đang xác nhận…" : returnStep === 1 ? "Tiếp tục" : "Xác nhận trả phòng"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
