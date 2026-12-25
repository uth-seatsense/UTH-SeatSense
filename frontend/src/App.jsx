import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import DownloadPage from "./pages/DownloadPage.jsx";
import LoginPage from "./pages/LoginPage.tsx";
import RoomDetailPage from "./pages/RoomDetailPage.tsx";
import MyBookingsPage from "./pages/MyBookingsPage.tsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import BookingPage from "./pages/BookingPage.tsx";
import HealthPage from "./pages/HealthPage.jsx";
import LibrarianCheckinPage from "./pages/LibrarianCheckinPage.tsx";
import LibrarianBookingsPage from "./pages/LibrarianBookingsPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute.tsx";
import AppTopbar from "./components/AppTopbar.tsx";
import { PreferencesSync } from "./preferences/preferences";
import LibrarianLayout from "./components/LibrarianLayout.jsx";
import { isStaffRole } from "./auth/roles.ts";
import ChatWidget from "./components/ChatWidget.tsx";

const navigation = [
  ["/dashboard", "Tổng quan"],
  ["/booking", "Đặt phòng"],
  ["/my-bookings", "Lịch đặt của tôi"],
];

export default function App() {
  return (
    <AuthProvider>
      <PreferencesSync />
      <Application />
    </AuthProvider>
  );
}

function Application() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const path = pathname.replace(/\/+$/, "") || "/";
  const hasSidebar = path === "/download" || path === "/" || path === "/dashboard" || path === "/booking" || path === "/my-bookings" || path === "/profile" || path.startsWith("/librarian/") || path === "/admin/rooms";
  const isStaff = isStaffRole(user?.role);

  return (
    <>
      {!hasSidebar && path !== "/login" && <AppTopbar />}
      {!hasSidebar && (
      <nav
        aria-label="Điều hướng chính"
        className="app-navigation"
      >
        <div className="app-navigation-links">
          {navigation.filter(([to]) => !isStaff || !["/booking", "/my-bookings"].includes(to)).map(([to, label]) => (
            <NavLink key={to} to={to} end>
              {label}
            </NavLink>
          ))}
          {isStaff && <NavLink to="/librarian/bookings">Quản lý phòng được đặt</NavLink>}
          {isStaff && <NavLink to="/librarian/checkin">Check-in thủ công</NavLink>}
        </div>
        {path === "/login" && (
          <NavLink className="app-navigation-login" to="/login" end>
            Đăng nhập
          </NavLink>
        )}
      </nav>
      )}
      <Routes>
        <Route path="/download" element={<DownloadPage />} />
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/rooms" element={<Navigate to="/booking" replace />} />
        <Route
          path="/rooms/:roomId"
          element={
            <ProtectedRoute>
              <RoomDetailPage />
            </ProtectedRoute>
          }
        />
        <Route path="/reservation" element={<Navigate to="/booking" replace />} />
        <Route
          path="/my-bookings"
          element={
            isStaff ? <Navigate to="/librarian/bookings" replace /> : <ProtectedRoute>
              <MyBookingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <ProfilePage />
            </ProtectedRoute>
          }
        />
        <Route element={<ProtectedRoute>{isStaff ? <LibrarianLayout /> : <Navigate to="/dashboard" replace />}</ProtectedRoute>}>
        <Route
          path="/librarian/checkin"
          element={
            <ProtectedRoute>
              {isStaff ? <LibrarianCheckinPage /> : <Navigate to="/dashboard" replace />}
            </ProtectedRoute>
          }
        />
        <Route
          path="/librarian/bookings"
          element={
            <ProtectedRoute>
              {isStaff ? <LibrarianBookingsPage /> : <Navigate to="/dashboard" replace />}
            </ProtectedRoute>
          }
        />
        <Route path="/admin/rooms" element={
          <ProtectedRoute>
            <Navigate to="/dashboard" replace />
          </ProtectedRoute>
        } />
        <Route path="/librarian/audit-logs" element={<Navigate to="/librarian/reports" replace />} />
        <Route path="/librarian/reports" element={<ReportsPage />} />
        </Route>
        <Route
          path="/checkin"
          element={
            <ProtectedRoute>
              {isStaff ? <Navigate to="/librarian/checkin" replace /> : <Navigate to="/my-bookings" replace />}
            </ProtectedRoute>
          }
        />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route
          path="/booking"
          element={
            isStaff ? <Navigate to="/librarian/bookings" replace /> : <ProtectedRoute>
              <BookingPage />
            </ProtectedRoute>
          }
        />
        <Route path="/health" element={<HealthPage />} />
        <Route
          path="*"
          element={
            <main className="skeleton-page">
              <h1>404</h1>
              <p>Không tìm thấy trang.</p>
              <NavLink to="/">Về trang chủ</NavLink>
            </main>
          }
        />
      </Routes>
      {user && <ChatWidget key={user.id} role={user.role} studentCode={user.student_code || ""} />}
    </>
  );
}

