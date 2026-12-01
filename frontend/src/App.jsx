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
import LibrarianCheckinPage from "./pages/LibrarianCheckinPage.jsx";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute.tsx";
import AppTopbar from "./components/AppTopbar.tsx";

const navigation = [
  ["/dashboard", "Tổng quan"],
  ["/booking", "Đặt phòng"],
  ["/my-bookings", "Lịch đặt của tôi"],
];

export default function App() {
  return (
    <AuthProvider>
      <Application />
    </AuthProvider>
  );
}

function Application() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const path = pathname.replace(/\/+$/, "") || "/";
  const hasSidebar = path === "/" || path === "/dashboard" || path === "/booking" || path === "/my-bookings" || path === "/profile";
  const isLibrarian = user?.role === "librarian";

  return (
    <>
      {!hasSidebar && path !== "/login" && <AppTopbar />}
      {!hasSidebar && (
      <nav
        aria-label="Điều hướng chính"
        className="app-navigation"
      >
        <div className="app-navigation-links">
          {navigation.map(([to, label]) => (
            <NavLink key={to} to={to} end>
              {label}
            </NavLink>
          ))}
          {isLibrarian && <NavLink to="/librarian/checkin">Check-in thủ thư</NavLink>}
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
            <ProtectedRoute>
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
        <Route
          path="/librarian/checkin"
          element={
            <ProtectedRoute>
              {isLibrarian ? <LibrarianCheckinPage /> : <Navigate to="/dashboard" replace />}
            </ProtectedRoute>
          }
        />
        <Route
          path="/checkin"
          element={
            <ProtectedRoute>
              <CheckinPage />
            </ProtectedRoute>
          }
        />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route
          path="/booking"
          element={
            <ProtectedRoute>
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

