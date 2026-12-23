import { useState, useEffect, useRef } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";
import { requestLoginOtp } from "../services/authApi.ts";

const EMAIL_HINT = "ten@ut.edu.vn";

function getAuthErrorMessage(error: unknown, fallback: string) {
  const authError = error as { code?: string; message?: string };
  if (isGatewayError(error)) return "Máy chủ chưa phản hồi. Kiểm tra email trước khi yêu cầu mã mới.";
  if (authError?.code === "otp_expired") return "Mã OTP đã hết hạn. Hãy gửi lại mã mới.";
  if (authError?.code === "invalid_otp") return "Mã OTP không đúng. Vui lòng kiểm tra lại.";
  if (authError?.code === "otp_resend_too_soon") return "Vui lòng đợi trước khi gửi lại mã.";
  if (authError?.code === "email_not_allowed") return "Email này chưa nằm trong danh sách được phép.";
  if (authError?.code === "email_auth_unavailable") return "OTP chưa được cấu hình. Hãy kiểm tra SMTP trên máy chủ.";
  if (authError?.code === "otp_delivery_failed") return "Không gửi được email OTP. Hãy kiểm tra cấu hình SMTP.";
  return authError?.message || fallback;
}

function isGatewayError(error: unknown) {
  const e = error as { status?: number; name?: string; code?: string };
  return [502, 504].includes(e?.status ?? 0) ||
    (e?.status === 503 && e?.code === "request_failed") ||
    e?.name === "TimeoutError" || e?.name === "TypeError";
}

const OTP_TTL_SECONDS = 300; // 5 phút
const RESEND_COOLDOWN = 60;

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function formatCountdown(secs: number) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${pad2(m)}:${pad2(s)}`;
}

export default function LoginPage() {
  const { user, login } = useAuth() as {
    user: unknown;
    login: (email: string, otp: string) => Promise<{ role?: string }>;
  };
  const location = useLocation();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "otp">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    (location.state as { authError?: string })?.authError ?? ""
  );
  const [rememberDevice, setRememberDevice] = useState(false);
  const [mockInbox, setMockInbox] = useState<{ to: string; otp: string } | null>(null);

  /* countdown OTP validity */
  const [otpTtl, setOtpTtl] = useState(OTP_TTL_SECONDS);
  /* resend cooldown */
  const [resendCooldown, setResendCooldown] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    // Wake Render with a read-only request. Never replay an OTP POST.
    if (!import.meta.env.PROD || user) return;
    const controller = new AbortController();
    fetch("/api/auth-ready", { signal: controller.signal, cache: "no-store" }).catch(() => {});
    return () => controller.abort();
  }, [user]);
  const otpTimerRef = useRef<number | null>(null);

  /* start / clear timers on step change */
  useEffect(() => {
    if (step === "otp") {
      otpTimerRef.current = window.setInterval(() => {
        setOtpTtl((value) => Math.max(0, value - 1));
        setResendCooldown((value) => Math.max(0, value - 1));
      }, 1000);
    }
    return () => {
      if (otpTimerRef.current !== null) window.clearInterval(otpTimerRef.current);
    };
  }, [step]);

  if (user) return <Navigate to="/dashboard" replace />;

  /* ?? Step 1: request OTP ???????????????????????????????????????????????? */
  async function handleSendOtp(event: React.FormEvent) {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Vui lòng nhập địa chỉ email hợp lệ của trường.");
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await requestLoginOtp(normalizedEmail);
      setEmail(normalizedEmail);
      setOtp("");
      setOtpTtl(result.expiresInSeconds ?? OTP_TTL_SECONDS);
      setResendCooldown(result.resendCooldownSeconds ?? RESEND_COOLDOWN);
      setMockInbox(result.mockInbox ?? null);
      setStep("otp");
    } catch (err: unknown) {
      if (isGatewayError(err) || (err as {code?: string})?.code === "otp_resend_too_soon") {
        setEmail(normalizedEmail);
        setOtp("");
        setOtpTtl(OTP_TTL_SECONDS);
        setResendCooldown(RESEND_COOLDOWN);
        setStep("otp");
      }
      setError(getAuthErrorMessage(err, "Không gửi được mã OTP. Hãy kiểm tra cấu hình email."));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function handleVerifyOtp(event: React.FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (otpTtl <= 0) {
        throw Object.assign(new Error("Mã OTP đã hết hạn. Hãy gửi lại mã mới."), { code: "otp_expired" });
      }
      const profile = await login(email.trim().toLowerCase(), otp);
      const roleDestination = isStaffRole(profile.role)
        ? "/librarian/bookings"
        : "/booking";
      const destination =
        (location.state as { from?: { pathname: string } })?.from?.pathname ??
        roleDestination;
      navigate(destination, { replace: true });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (otpTtl > 0 && (code === "invalid_otp" || code === "otp_expired")) {
        setError("Mã OTP không đúng. Vui lòng kiểm tra lại.");
      } else {
        setError(getAuthErrorMessage(err, "Không xác thực được OTP. Vui lòng thử lại."));
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0 || busy) return;
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await requestLoginOtp(email.trim().toLowerCase());
      setOtp("");
      setOtpTtl(result.expiresInSeconds ?? OTP_TTL_SECONDS);
      setResendCooldown(result.resendCooldownSeconds ?? RESEND_COOLDOWN);
      setMockInbox(result.mockInbox ?? null);
    } catch (err: unknown) {
      setError(getAuthErrorMessage(err, "Không gửi lại được mã OTP. Vui lòng thử lại sau."));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="lp-root">
      {/* ?? Header ??????????????????????????????????????????????????????? */}
      <header className="lp-header">
        <div className="lp-brand">
          <div className="lp-brand-mark">
            <span className="material-symbols-outlined">school</span>
          </div>
          <div className="lp-brand-copy">
            <strong>UTH-SeatSense</strong>
            <small>· Thư viện UTH</small>
          </div>
        </div>
        <nav className="lp-header-nav" aria-label="Điều hướng phụ">
          <a href="#" className="lp-nav-link">Quy định thư viện</a>
          <a href="#" className="lp-nav-link">Hỗ trợ kỹ thuật</a>
          <a
            href="https://portal.ut.edu.vn"
            target="_blank"
            rel="noreferrer"
            className="lp-portal-btn"
          >
            Cổng thông tin ĐH GTVT
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>open_in_new</span>
          </a>
          <button className="lp-icon-btn" aria-label="Trợ giúp">
            <span className="material-symbols-outlined">help_outline</span>
          </button>
        </nav>
      </header>

      {/* ?? Background ??????????????????????????????????????????????????? */}
      <div className="lp-bg" aria-hidden="true" />

      {/* ?? Main content ????????????????????????????????????????????????? */}
      <main className="lp-main">
        <div className="lp-card" role="region" aria-label="Đăng nhập UTH-SeatSense">
          {/* eyebrow */}
          <div className="lp-eyebrow-wrap">
            <span className="lp-eyebrow">
              <span className="material-symbols-outlined" style={{ fontSize: 13 }}>school</span>
              CỔNG THƯ VIỆN UTH
            </span>
          </div>

          <h1 className="lp-title">Đăng nhập UTH-SeatSense</h1>
          <p className="lp-subtitle">
            Dành cho sinh viên và thủ thư.
          </p>

          {/* ?? Error alert ???????????????????????????????????????????? */}
          {error && (
            <div className="lp-alert" role="alert">
              <span className="material-symbols-outlined lp-alert-icon">error</span>
              <div className="lp-alert-body">
                <strong>Xác thực không thành công:</strong>{" "}
                {error}
              </div>
            </div>
          )}

          {/* ?? Form ??????????????????????????????????????????????????? */}
          <form onSubmit={step === "email" ? handleSendOtp : handleVerifyOtp}>
            {/* Email field */}
            <div className="lp-field-group">
              <div className="lp-field-label-row">
                <label className="lp-label" htmlFor="lp-email">
                  Email trường <span className="lp-required">*</span>
                </label>
                <span className="lp-hint">VD: {EMAIL_HINT}</span>
              </div>
              <div className="lp-input-row">
                <span className="lp-input-icon material-symbols-outlined">mail</span>
                <input
                  id="lp-email"
                  className="lp-input lp-input--with-btn"
                  type="email"
                  autoComplete="email"
                  placeholder={EMAIL_HINT}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy || step === "otp"}
                  required
                />
                {step === "email" ? (
                  <button
                    type="submit"
                    className="lp-send-btn"
                    disabled={busy || !email.trim()}
                  >
                    {busy ? "Đang gửi…" : "Gửi mã OTP"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="lp-change-btn"
                    onClick={() => {
                      setStep("email");
                      setOtp("");
                      setError("");
                      setMockInbox(null);
                    }}
                  >
                    Đổi email
                  </button>
                )}
              </div>
            </div>

            {/* OTP field shown after email submission */}
            {step === "otp" && (
              <>
                {mockInbox && (
                  <div className="lp-mock-inbox" role="status" aria-label="Hộp thư mẫu">
                    <strong>Hộp thư mẫu · {mockInbox.to}</strong>
                    <span>Mã OTP: <b>{mockInbox.otp}</b></span>
                  </div>
                )}
                <div className="lp-field-group lp-field-group--mt">
                  <div className="lp-field-label-row">
                    <label className="lp-label" htmlFor="lp-otp">
                      Mã xác thực OTP (6 chữ số) <span className="lp-required">*</span>
                    </label>
                    <span className="lp-otp-ttl">
                      <span
                        className="material-symbols-outlined"
                        style={{ fontSize: 13, color: otpTtl < 60 ? "#ba1a1a" : "#b76b00" }}
                      >schedule</span>
                      Mã có hiệu lực trong{" "}
                      <span style={{ color: otpTtl < 60 ? "#ba1a1a" : "#b76b00", fontWeight: 650 }}>
                        {formatCountdown(otpTtl)}
                      </span>
                    </span>
                  </div>
                  <div className="lp-input-row">
                    <span className="lp-input-icon material-symbols-outlined">pin</span>
                    <input
                      id="lp-otp"
                      className="lp-input lp-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      placeholder="? ? ? ? ? ?"
                      value={otp}
                      onChange={(e) =>
                        setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      disabled={busy}
                      required
                    />
                  </div>
                </div>

                {/* Remember + Resend row */}
                <div className="lp-remember-row">
                  <label className="lp-checkbox-label">
                    <input
                      type="checkbox"
                      checked={rememberDevice}
                      onChange={(e) => setRememberDevice(e.target.checked)}
                    />
                    Ghi nhớ thiết bị này
                  </label>
                  <button
                    type="button"
                    className="lp-resend-btn"
                    onClick={handleResend}
                    disabled={resendCooldown > 0 || busy}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>refresh</span>
                    Gửi lại mã{resendCooldown > 0 ? ` (${resendCooldown}s)` : ""}
                  </button>
                </div>

                {/* Primary CTA */}
                <button
                  type="submit"
                  className="lp-cta-btn"
                  disabled={busy || otp.length < 6}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                    verified_user
                  </span>
                  {busy ? "Đang xác thực…" : "Xác thực OTP & Đăng nhập"}
                </button>
              </>
            )}
          </form>

          {/* ?? SSO divider ???????????????????????????????????????????? */}
          <div className="lp-divider">
            <span>ĐĂNG NHẬP LIÊN KẾT</span>
          </div>

          <button
            type="button"
            className="lp-sso-btn"
            disabled
            aria-label="Đăng nhập qua UTH Single Sign-On (sắp triển khai)"
            title="Chức năng SSO chưa khả dụng. Vui lòng đăng nhập bằng email và mã OTP."
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>account_balance</span>
            UTH Single Sign-On (Sắp triển khai)
            <span className="material-symbols-outlined lp-sso-arrow">arrow_forward</span>
          </button>

          {/* Info note */}
          <div className="lp-note">
            <span className="material-symbols-outlined lp-note-icon">info</span>
            <p>
              Sử dụng email trường để nhận mã OTP. Hệ thống tự xác định quyền
              truy cập theo tài khoản. Nếu cần cấp quyền thủ thư hoặc gặp sự cố
              đăng nhập, vui lòng liên hệ thủ thư phụ trách.
            </p>
          </div>
        </div>
      </main>

      {/* ?? Footer ??????????????????????????????????????????????????????? */}
      <footer className="lp-footer">
        <span>UTH-SeatSense · Thư viện UTH</span>
        <nav className="lp-footer-links" aria-label="Điều hướng chân trang">
          <a href="#">Điều khoản dịch vụ</a>
          <a href="#">Bảo mật thông tin</a>
          <a href="#">Hướng dẫn sử dụng</a>
          <a href="#">Liên hệ Trung tâm CNTT</a>
        </nav>
      </footer>
    </div>
  );
}







