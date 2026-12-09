import { useEffect, useRef, useState } from "react";
import RoomManagementPage from "../pages/RoomManagementPage.jsx";
import "../styles/librarian.css";
import "../styles/admin.css";
import "../styles/room-management-dialog.css";

export default function RoomManagementDialog({ onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="room-management-dialog librarian-shell admin-shell"
      aria-label="Chỉnh sửa phòng và sức chứa"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="room-management-dialog-bar">
        <span>Quản lý không gian thư viện</span>
        <button type="button" className="button button--quiet" disabled={busy} onClick={onClose} aria-label="Đóng bảng chỉnh sửa phòng">
          Đóng
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      <RoomManagementPage onSaved={onSaved} onBusyChange={setBusy} />
    </dialog>
  );
}
