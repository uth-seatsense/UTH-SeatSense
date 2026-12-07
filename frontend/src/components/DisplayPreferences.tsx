import { usePreferences } from "../preferences/preferences";
import "../styles/display-preferences.css";

export default function DisplayPreferences({
  expanded = false,
}: {
  expanded?: boolean;
}) {
  const { theme, setTheme } = usePreferences();
  return (
    <div
      className={`display-preferences${expanded ? " display-preferences--expanded" : ""}`}
    >
      <button
        type="button"
        className="display-preferences-theme"
        aria-label="Chế độ tối"
        aria-pressed={theme === "dark"}
        title={
          theme === "dark"
            ? "Chuyển sang chế độ sáng"
            : "Chuyển sang chế độ tối"
        }
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          {theme === "dark" ? "light_mode" : "dark_mode"}
        </span>
        <span>
          {expanded
            ? theme === "dark"
              ? "Chế độ tối"
              : "Chế độ sáng"
            : theme === "dark"
              ? "Tối"
              : "Sáng"}
        </span>
      </button>
      {expanded && <p>Lựa chọn được lưu trên trình duyệt này.</p>}
    </div>
  );
}
