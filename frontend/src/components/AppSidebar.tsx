import { Link, NavLink, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import "../styles/app-sidebar.css";

export default function AppSidebar() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  return (
    <aside className="uth-sidebar" aria-label="Menu UTH-SeatSense">
      <Link className="uth-sidebar-brand" to="/dashboard">
        <span className="uth-sidebar-logo">
          <span className="material-symbols-outlined" aria-hidden="true">
            school
          </span>
        </span>
        <span>
          <strong>UTH-SeatSense</strong>
          <small>Đại học Giao thông Vận tải TP.HCM</small>
        </span>
      </Link>
      <nav className="uth-sidebar-nav" aria-label="Điều hướng chính">
        <NavLink to="/dashboard" end>
          <span className="material-symbols-outlined" aria-hidden="true">
            dashboard
          </span>
          Tổng quan
        </NavLink>
        {user?.role !== "librarian" && user?.role !== "admin" && <><NavLink to="/booking" end>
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
        </NavLink></>}
        {(user?.role === "librarian" || user?.role === "admin") && (
          <>
            <NavLink to="/librarian/bookings">
              <span className="material-symbols-outlined" aria-hidden="true">
                event_note
              </span>
              {user?.role === "admin" ? "Lượt đặt phòng" : "Quản lý phòng được đặt"}
            </NavLink>
            <NavLink to="/librarian/checkin">
              <span className="material-symbols-outlined" aria-hidden="true">
                how_to_reg
              </span>
              Check-in thủ công
            </NavLink>
            <NavLink to="/librarian/audit-logs">
              <span className="material-symbols-outlined" aria-hidden="true">history</span>
              {user?.role === "admin" ? "Lịch sử thay đổi" : "Nhật ký chỉnh sửa"}
            </NavLink>
            <NavLink to="/librarian/reports">
              <span className="material-symbols-outlined" aria-hidden="true">bar_chart</span>
              Thống kê & báo cáo
            </NavLink>
          </>
        )}
        {user?.role === "admin" && (
          <NavLink to="/admin/rooms">
            <span className="material-symbols-outlined" aria-hidden="true">meeting_room</span>
            Phòng & sức chứa
          </NavLink>
        )}
      </nav>
      <div className="uth-sidebar-bottom">
        <Link
          to="/dashboard#notices"
          onClick={() =>
            document
              .getElementById("notices")
              ?.scrollIntoView({ behavior: "smooth" })
          }
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            help
          </span>
          Hỗ trợ & Hướng dẫn
        </Link>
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
    </aside>
  );
}
