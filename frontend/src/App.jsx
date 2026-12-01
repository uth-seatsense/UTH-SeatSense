import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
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
import LibrarianBookingsPage from "./pages/LibrarianBookingsPage.jsx";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute.tsx";
import { useState } from "react";

const navigation = [
  ["/dashboard", "T\u1ed5ng quan"],
  ["/booking", "\u0110\u1eb7t ph\u00f2ng"],
  ["/my-bookings", "L\u1ecbch \u0111\u1eb7t c\u1ee7a t\u00f4i"],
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
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [navigationError, setNavigationError] = useState("");
  const path = pathname.replace(/\/+$/, "") || "/";
  const hasSidebar = path === "/" || path === "/dashboard" || path === "/booking" || path === "/my-bookings" || path === "/librarian/bookings";
  const isLibrarian = user?.role === "librarian";

  return (
    <>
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
          {isLibrarian && <NavLink to="/librarian/bookings">Qu\u1ea3n l\u00fd ph\u00f2ng \u0111\u01b0\u1ee3c \u0111\u1eb7t</NavLink>}
          {isLibrarian && <NavLink to="/librarian/checkin">Check-in thủ thư</NavLink>}
        </div>
        {user ? (
          <div className="app-navigation-account">
            <span>{user.display_name || user.email}</span>
            <button
              className="button button--quiet"
              onClick={async () => {
                setNavigationError("");
                try {
                  await signOut();
                  navigate("/login", { replace: true });
                } catch (error) {
                  setNavigationError(error.message);
                }
              }}
              type="button"
            >
              Đăng xuất
            </button>
          </div>
        ) : (
          <NavLink className="app-navigation-login" to="/login" end>
            Đăng nhập
          </NavLink>
        )}
      </nav>
      )}
      {navigationError && (
        <p
          className="feedback feedback--error navigation-feedback"
          role="alert"
        >
          Đã đăng xuất khỏi thiết bị nhưng máy chủ chưa xác nhận:{" "}
          {navigationError}
        </p>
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
        <Route
          path="/checkin"
          element={
            <ProtectedRoute>
              <CheckinPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/librarian/checkin"
          element={
            <ProtectedRoute>
              <LibrarianCheckinPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/librarian/bookings"
          element={
            <ProtectedRoute>
              <LibrarianBookingsPage />
            </ProtectedRoute>
          }
        />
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

