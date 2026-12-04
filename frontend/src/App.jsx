import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import LoginPage from "./pages/LoginPage.tsx";
import RoomDetailPage from "./pages/RoomDetailPage.tsx";
import MyBookingsPage from "./pages/MyBookingsPage.tsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import CheckinPage from "./pages/CheckinPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import BookingPage from "./pages/BookingPage.tsx";
import HealthPage from "./pages/HealthPage.jsx";
import LibrarianCheckinPage from "./pages/LibrarianCheckinPage.tsx";
import LibrarianBookingsPage from "./pages/LibrarianBookingsPage.jsx";
import RoomManagementPage from "./pages/RoomManagementPage.jsx";
import AuditLogsPage from "./pages/AuditLogsPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute.tsx";
import AppTopbar from "./components/AppTopbar.tsx";
import { PreferencesSync } from "./preferences/preferences";
import LibrarianLayout from "./components/LibrarianLayout.jsx";

const navigation = [
  ["/dashboard", "T\u1ed5ng quan"],
  ["/booking", "\u0110\u1eb7t ph\u00f2ng"],
  ["/my-bookings", "L\u1ecbch \u0111\u1eb7t c\u1ee7a t\u00f4i"],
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
  const hasSidebar = path === "/" || path === "/dashboard" || path === "/booking" || path === "/my-bookings" || path === "/profile" || path.startsWith("/librarian/") || path === "/admin/rooms";
  const isLibrarian = user?.role === "librarian";
  const isStaff = isLibrarian || user?.role === "admin";

  return (
    <>
      {!hasSidebar && path !== "/login" && <AppTopbar />}
      {!hasSidebar && (
      <nav
        aria-label="Điều hướng chính"
        className="app-navigation"
      >
        <div className="app-navigation-links">
          {navigation.filter(([to]) => !isLibrarian || !["/booking", "/my-bookings"].includes(to)).map(([to, label]) => (
            <NavLink key={to} to={to} end>
              {label}
            </NavLink>
          ))}
          {isStaff && <NavLink to="/librarian/bookings">Qu\u1ea3n l\u00fd ph\u00f2ng \u0111\u01b0\u1ee3c \u0111\u1eb7t</NavLink>}
          {isStaff && <NavLink to="/librarian/checkin">Check-in thủ công</NavLink>}
          {isStaff && <NavLink to="/librarian/audit-logs">Nhật ký chỉnh sửa</NavLink>}
          {user?.role === "admin" && <NavLink to="/admin/rooms">Quản lý phòng</NavLink>}
        </div>
        {path === "/login" && (
          <NavLink className="app-navigation-login" to="/login" end>
            Đăng nhập
          </NavLink>
        )}
      </nav>
      )}
      <Routes>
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
            isLibrarian ? <Navigate to="/librarian/bookings" replace /> : <ProtectedRoute>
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
            {user?.role === "admin" ? <RoomManagementPage /> : <Navigate to="/dashboard" replace />}
          </ProtectedRoute>
        } />
        <Route path="/librarian/audit-logs" element={
          <ProtectedRoute>
            {isStaff ? <AuditLogsPage /> : <Navigate to="/dashboard" replace />}
          </ProtectedRoute>
        } />
        <Route path="/librarian/reports" element={<ReportsPage />} />
        </Route>
        <Route path="/checkin" element={<ProtectedRoute><CheckinPage /></ProtectedRoute>} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route
          path="/booking"
          element={
            isLibrarian ? <Navigate to="/librarian/bookings" replace /> : <ProtectedRoute>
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
    </>
  );
}

