import { Outlet } from "react-router-dom";
import AppSidebar from "./AppSidebar.tsx";
import AccountProfileLink from "./AccountProfileLink.jsx";
import AppTopbar from "./AppTopbar.tsx";
import { useAuth } from "../auth/AuthContext.jsx";
import "../styles/librarian.css";
import "../styles/admin.css";

export default function LibrarianLayout() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  return (
    <div className={`uth-app-shell librarian-shell${isAdmin ? " admin-shell" : ""}`}>
      <AppSidebar />
      <div className="uth-app-workspace">
        {isAdmin ? <AppTopbar /> : <header className="librarian-toolbar">
          <div>
            <span className="eyebrow">UTH / KHÔNG GIAN HỌC TẬP</span>
            <strong>Bàn làm việc thư viện</strong>
          </div>
          <AccountProfileLink />
        </header>}
        <Outlet />
      </div>
    </div>
  );
}
