import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AccountProfileLink from "./AccountProfileLink.jsx";
import "../styles/app-topbar.css";
import { getPersonalDashboard } from "../services/profileApi.js";

type Props = { searchValue?: string; onSearchChange?: (value: string) => void };

export default function AppTopbar({ searchValue, onSearchChange }: Props) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<
    { id: string; title: string; message: string }[] | null
  >(null);
  const [noticeError, setNoticeError] = useState("");
  const notificationRef = useRef<HTMLDivElement>(null);
  const notificationButton = useRef<HTMLButtonElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (!open || !user) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await getPersonalDashboard({
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setNotices(result.notifications);
          setNoticeError("");
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setNoticeError(
            error instanceof Error ? error.message : "Không thể tải thông báo.",
          );
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 30000);
      }
    }
    setNotices(null);
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [open, user]);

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
      <form
        className="uth-topbar-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (!onSearchChange)
            navigate(`/booking?q=${encodeURIComponent(query.trim())}`);
        }}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          search
        </span>
        <input
          type="search"
          aria-label="Tìm phòng"
          placeholder="Tìm phòng học, không gian học tập..."
          value={searchValue ?? query}
          onChange={(event) => {
            if (onSearchChange) onSearchChange(event.target.value);
            else setQuery(event.target.value);
          }}
        />
      </form>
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
        </button>
        {open && (
          <section
            id="uth-topbar-notices"
            className="uth-topbar-popover"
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
              notices.map((notice) => (
                <article key={notice.id}>
                  <strong>{notice.title}</strong>
                  <p>{notice.message}</p>
                </article>
              ))
            )}
            <p>
              Xem lịch đặt, trạng thái phòng và vé check-in trong mục Lịch đặt
              của tôi.
            </p>
            <Link to="/my-bookings" onClick={() => setOpen(false)}>
              Xem lịch đặt của tôi →
            </Link>
            <Link to="/checkin" onClick={() => setOpen(false)}>
              Mở trang check-in QR →
            </Link>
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
