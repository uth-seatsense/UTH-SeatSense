import { Outlet } from "react-router-dom";
import AppSidebar from "./AppSidebar.tsx";
import AppTopbar from "./AppTopbar.tsx";
import "../styles/librarian.css";
import "../styles/admin.css";

export default function LibrarianLayout() {
  return (
    <div className="uth-app-shell librarian-shell admin-shell">
      <AppSidebar />
      <div className="uth-app-workspace">
        <AppTopbar />
        <Outlet />
      </div>
    </div>
  );
}
