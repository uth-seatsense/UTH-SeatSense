import { Link, NavLink, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";
import "../styles/app-sidebar.css";

export default function AppSidebar() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const isStaff = isStaffRole(user?.role);

  return (
    <aside
      className={`uth-sidebar${menuOpen ? " is-open" : ""}`}
      aria-label="Menu UTH-SeatSense"
    >
      <Link className="uth-sidebar-brand" to="/dashboard">
        <span className="uth-sidebar-logo">
          <span className="material-symbols-outlined" aria-hidden="true">
            school
          </span>
        </span>
        <span>
          <strong>UTH-SeatSense</strong>
          <small>· Thư viện UTH</small>
        </span>
      </Link>
      <button
        className="uth-sidebar-menu-toggle"
        type="button"
        aria-label={menuOpen ? "Đóng menu" : "Mở menu"}
        aria-expanded={menuOpen}
        aria-controls="uth-sidebar-menu"
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          {menuOpen ? "close" : "menu"}
        </span>
      </button>
      <div
        className="uth-sidebar-content"
        id="uth-sidebar-menu"
        onClick={() => setMenuOpen(false)}
      >
        <nav className="uth-sidebar-nav" aria-label="Điều hướng chính">
          <NavLink to="/dashboard" end>
            <span className="material-symbols-outlined" aria-hidden="true">
              dashboard
            </span>
            Tổng quan
          </NavLink>
          {!isStaff && (
            <>
              <NavLink to="/booking" end>
                <span className="material-symbols-outlined" aria-hidden="true">
                  meeting_room
                </span>
                Đặt phòng học
              </NavLink>
              <NavLink to="/my-bookings" end>
                <span className="material-symbols-outlined" aria-hidden="true">
                  history
                </span>
                Lịch đặt
              </NavLink>
            </>
          )}
          {isStaff && (
            <>
              <NavLink to="/librarian/bookings">
                <span className="material-symbols-outlined" aria-hidden="true">
                  event_note
                </span>
                Lượt đặt phòng
              </NavLink>
              <NavLink to="/librarian/checkin">
                <span className="material-symbols-outlined" aria-hidden="true">
                  how_to_reg
                </span>
                Check-in thủ công
              </NavLink>
              <NavLink to="/librarian/reports">
                <span className="material-symbols-outlined" aria-hidden="true">
                  bar_chart
                </span>
                Thống kê & báo cáo
              </NavLink>
            </>
          )}
          <NavLink to="/download" end>
            <span className="material-symbols-outlined" aria-hidden="true">smartphone</span>
            Tải ứng dụng
          </NavLink>
        </nav>
        <div className="uth-sidebar-bottom">
          <NavLink
            to="/profile#account-settings"
            onClick={() =>
              document
                .getElementById("account-settings")
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              settings
            </span>
            Cài đặt tài khoản
          </NavLink>
          {user ? (
            <button
              type="button"
              className="uth-sidebar-logout"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await signOut();
                } catch {
                  // AuthContext clears the local session even if the server is unavailable.
                } finally {
                  navigate("/login", { replace: true });
                  setBusy(false);
                }
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                logout
              </span>
              {busy ? "Đang đăng xuất..." : "Đăng xuất"}
            </button>
          ) : (
            <Link to="/login">
              <span className="material-symbols-outlined" aria-hidden="true">
                login
              </span>
              Đăng nhập
            </Link>
          )}
        </div>
      </div>
    </aside>
  );
}
