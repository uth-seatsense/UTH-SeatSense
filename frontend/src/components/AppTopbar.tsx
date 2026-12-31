import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";
import AccountProfileLink from "./AccountProfileLink.jsx";
import "../styles/app-topbar.css";
import { getNotifications, markNotificationRead } from "../services/api.js";

export default function AppTopbar() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<
    { id: string; title: string; message: string }[] | null
  >(null);
  const [noticeError, setNoticeError] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const notificationRef = useRef<HTMLDivElement>(null);
  const notificationButton = useRef<HTMLButtonElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const result = await getNotifications({
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setNotices(result.items.map((item: any) => ({ ...item, id: String(item.id) })));
          setUnreadCount(result.unread_count);
          setNoticeError("");
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setNoticeError(
            error instanceof Error ? error.message : "Không thể tải thông báo.",
          );
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 5000);
      }
    }
    const refreshWhenVisible = () => {
      if (document.visibilityState !== "hidden") {
        if (timer !== undefined) clearTimeout(timer);
        void load();
      }
    };
    const refreshAfterBookingChange = () => {
      if (timer !== undefined) clearTimeout(timer);
      void load();
    };
    setNotices(null);
    load();
    window.addEventListener("focus", refreshWhenVisible);
    window.addEventListener("seatsense:notifications-refresh", refreshAfterBookingChange);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener("seatsense:notifications-refresh", refreshAfterBookingChange);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [user]);

  useEffect(() => {
    const anchor = hash.slice(1);
    if (["dash-areas", "notices", "account-settings"].includes(anchor)) {
      document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" });
    }
  }, [pathname, hash]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!notificationRef.current?.contains(event.target as Node))
        setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        notificationButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <header className="uth-topbar" aria-label="Thanh công cụ chung">
      <nav className="uth-topbar-links" aria-label="Tiện ích chung">
        <Link
          to="/dashboard#dash-areas"
          onClick={() => {
            if (pathname === "/dashboard")
              document
                .getElementById("dash-areas")
                ?.scrollIntoView({ behavior: "smooth" });
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            map
          </span>
          Sơ đồ trường
        </Link>
        <a href="https://portal.ut.edu.vn" target="_blank" rel="noreferrer">
          <span className="material-symbols-outlined" aria-hidden="true">
            open_in_new
          </span>
          Cổng Portal UTH
        </a>
      </nav>
      <div className="uth-topbar-notifications" ref={notificationRef}>
        <button
          ref={notificationButton}
          type="button"
          className="uth-topbar-bell"
          aria-label="Thông báo thư viện"
          aria-expanded={open}
          aria-controls="uth-topbar-notices"
          onClick={() => setOpen(!open)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            notifications
          </span>
          {unreadCount > 0 && <span className="uth-topbar-unread" aria-label={`${unreadCount} thông báo chưa đọc`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </button>
        {open && (
          <section
            id="uth-topbar-notices"
            className="uth-topbar-popover"
            data-audience={isStaffRole(user?.role) ? "staff" : "student"}
            aria-label="Thông tin thư viện"
          >
            <h2>Thông tin & nhắc nhở</h2>
            {!user ? (
              <p>Đăng nhập để xem thông báo của bạn.</p>
            ) : noticeError ? (
              <p role="alert">Không thể tải thông báo: {noticeError}</p>
            ) : !notices ? (
              <p role="status">Đang tải thông báo...</p>
            ) : !notices.length ? (
              <p>Chưa có thông báo mới.</p>
            ) : (
              notices.slice(0, 5).map((notice: any) => (
                <article key={notice.id} onClick={() => { if (!notice.read_at) markNotificationRead(Number(notice.id)).then(() => setUnreadCount((count) => Math.max(0, count - 1))).catch(() => {}); }}>
                  <strong>{notice.title}</strong>
                  {notice.booking_context && <small>{notice.booking_context}</small>}
                  <p>{notice.message}</p>
                </article>
              ))
            )}
            {(notices?.length ?? 0) > 5 && (
              <p className="uth-topbar-recent-note">Đang hiển thị 5 thông báo gần nhất.</p>
            )}
            <p>
              Xem lịch đặt, trạng thái phòng và vé check-in trong mục Lịch đặt
              của tôi.
            </p>
            <Link to={isStaffRole(user?.role) ? "/librarian/bookings" : "/my-bookings"} onClick={() => setOpen(false)}>
              {isStaffRole(user?.role) ? "Quản lý phòng được đặt →" : "Xem lịch đặt của tôi →"}
            </Link>
            {isStaffRole(user?.role) && (
              <Link to="/librarian/checkin" onClick={() => setOpen(false)}>
                Mở trang check-in QR →
              </Link>
            )}
          </section>
        )}
      </div>
      <div className="uth-topbar-account">
        {user ? (
          <AccountProfileLink />
        ) : (
          <NavLink
            className="uth-topbar-login"
            to="/login"
            state={{ from: { pathname } }}
          >
            Đăng nhập
          </NavLink>
        )}
      </div>
    </header>
  );
}
