import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import "../styles/account-profile-link.css";

export default function AccountProfileLink() {
  const { user } = useAuth();
  if (!user) return null;
  const name = user.display_name || user.email || "Sinh viên UTH";
  const initials = name.trim().split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase();

  return (
    <Link className="account-profile-link" to="/profile" aria-label={`Mở hồ sơ cá nhân của ${name}`}>
      <span className="account-profile-link__avatar" aria-hidden="true">{initials}</span>
      <span className="account-profile-link__details">
        <strong>{name}</strong>
        <small>{user.student_code || user.email}</small>
      </span>
    </Link>
  );
}
