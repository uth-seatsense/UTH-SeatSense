import { useEffect, useState } from "react";
import { getAuditLogs } from "../services/api.js";

const PAGE_SIZE = 10;
const ACTION_LABELS = {
  staff_cancel_booking: "Nhân viên hủy lượt đặt",
  manual_checkin: "Check-in thủ công",
  create_room: "Tạo phòng",
  update_room: "Cập nhật phòng",
};
const ENTITY_LABELS = { booking: "Lượt đặt", room: "Phòng" };
const HIDDEN_CHANGE_FIELDS = new Set(["building", "location"]);
const FIELD_LABELS = {
  amenities: "Tiện nghi",
  campus_code: "Cơ sở",
  capacity: "Sức chứa",
  code: "Mã phòng",
  equipment: "Thiết bị",
  is_active: "Đang hoạt động",
  name: "Tên phòng",
  reason: "Lý do",
  room_type: "Loại phòng",
  status: "Trạng thái",
};
const STATUS_LABELS = {
  active: "Hoạt động",
  booked: "Đã đặt",
  cancelled: "Đã hủy",
  checked_in: "Đã check-in",
  closed: "Đã đóng",
  completed: "Hoàn tất",
  maintenance: "Bảo trì",
  no_show: "Vắng mặt",
};
const ROOM_TYPE_LABELS = {
  free_area: "Khu tự học",
  topic_room: "Phòng chuyên đề",
};

function formatAuditValue(value, field) {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "status") return STATUS_LABELS[value] || String(value);
  if (field === "room_type") return ROOM_TYPE_LABELS[value] || String(value);
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (Array.isArray(value)) {
    return value.map((item) => formatAuditValue(item)).join(", ") || "—";
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([key]) => !HIDDEN_CHANGE_FIELDS.has(key));
    return entries.length
      ? entries
        .map(([key, item]) => `${FIELD_LABELS[key] || key}: ${formatAuditValue(item, key)}`)
        .join("; ")
      : "—";
  }
  return String(value);
}

function formatAuditChanges(changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    return ["Không có chi tiết thay đổi."];
  }

  const isSnapshot =
    Object.prototype.hasOwnProperty.call(changes, "before") ||
    Object.prototype.hasOwnProperty.call(changes, "after");
  if (isSnapshot) {
    const before = changes.before && typeof changes.before === "object" ? changes.before : {};
    const after = changes.after && typeof changes.after === "object" ? changes.after : {};
    const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    const lines = fields
      .filter((field) =>
        !HIDDEN_CHANGE_FIELDS.has(field) &&
        JSON.stringify(before[field]) !== JSON.stringify(after[field]))
      .map((field) => {
        const label = FIELD_LABELS[field] || field;
        const hasBefore = Object.prototype.hasOwnProperty.call(before, field);
        const hasAfter = Object.prototype.hasOwnProperty.call(after, field);
        if (!hasBefore) return `${label}: ${formatAuditValue(after[field], field)}`;
        if (!hasAfter) return `${label}: ${formatAuditValue(before[field], field)} → Đã xóa`;
        return `${label}: ${formatAuditValue(before[field], field)} → ${formatAuditValue(after[field], field)}`;
      });
    return lines.length ? lines : ["Không có thay đổi được ghi nhận."];
  }

  const lines = Object.entries(changes).filter(([field]) => !HIDDEN_CHANGE_FIELDS.has(field)).map(([field, value]) => {
    const label = FIELD_LABELS[field] || field;
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.prototype.hasOwnProperty.call(value, "old") &&
      Object.prototype.hasOwnProperty.call(value, "new")
    ) {
      return `${label}: ${formatAuditValue(value.old, field)} → ${formatAuditValue(value.new, field)}`;
    }
    return `${label}: ${formatAuditValue(value, field)}`;
  });
  return lines.length ? lines : ["Không có thay đổi được ghi nhận."];
}

export default function AuditLogsPanel() {
  const [roomId, setRoomId] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getAuditLogs({ roomId, offset, limit: PAGE_SIZE, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message || "Không tải được nhật ký.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [roomId, offset, retry]);

  return (
    <section className="reports-audit-logs" aria-labelledby="audit-logs-title">
      <header className="reports-panel-heading">
        <div>
          <h2 id="audit-logs-title">Nhật ký hoạt động</h2>
          <p>Theo dõi ai đã thực hiện thao tác nào và đối tượng bị tác động.</p>
        </div>
      </header>
      <section className="feature-panel">
        <div className="audit-log-toolbar">
          <div className="audit-log-filter">
            <label htmlFor="audit-room-filter">Lọc theo ID phòng</label>
            <input id="audit-room-filter" type="number" min={1} step={1} value={roomId} onChange={(event) => {
              const value = event.target.value;
              if (value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 1)) return;
              if (value === roomId) return;
              setLoading(true); setError("");
              setRoomId(value); setOffset(0);
            }} placeholder="Để trống để xem tất cả" aria-describedby="audit-room-filter-help" />
            <small id="audit-room-filter-help" className="audit-log-filter-help">
              Lọc thao tác trên phòng và các lượt đặt thuộc phòng đó.
            </small>
          </div>
          <button className="button button--quiet audit-log-refresh" disabled={loading} type="button" onClick={() => {
            setLoading(true); setError(""); setRetry((value) => value + 1);
          }}>
            <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
            Làm mới nhật ký
          </button>
        </div>
        {error && <p role="alert" className="feedback feedback--error">{error}</p>}
        <p role="status" className="audit-log-summary">{loading ? "Đang tải nhật ký…" : `${result.total} bản ghi`}</p>
        <div className="librarian-booking-table-wrap">
          <table className="librarian-booking-table">
            <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết thay đổi</th></tr></thead>
            <tbody>
              {!loading && !error && !result.items.length && <tr><td colSpan={5}>Chưa có nhật ký phù hợp.</td></tr>}
              {!loading && !error && result.items.map((log) => <tr key={log.log_id}>
                <td>{new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(log.created_at))}</td>
                <td>
                  {log.actor_name || (log.actor_id == null ? "Hệ thống" : `Tài khoản #${log.actor_id}`)}
                  {log.actor_id != null && <small>ID tài khoản {log.actor_id}</small>}
                </td>
                <td>{ACTION_LABELS[log.action] || log.action.replace(/_/g, " ")}</td>
                <td>{ENTITY_LABELS[log.entity_type] || log.entity_type || "Đối tượng"} #{log.entity_id ?? "—"}</td>
                <td>
                  <details>
                    <summary>Xem thay đổi</summary>
                    <ul className="audit-log-details">
                      {formatAuditChanges(log.changes).map((line, index) => <li key={`${log.log_id}-${index}`}>{line}</li>)}
                    </ul>
                  </details>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <footer className="librarian-booking-pagination">
          <span>Trang {Math.floor(offset / PAGE_SIZE) + 1} / {Math.max(1, Math.ceil(result.total / PAGE_SIZE))}</span>
          <div>
            <button type="button" className="button button--quiet" disabled={loading || offset === 0} onClick={() => {
              setLoading(true); setError(""); setOffset((value) => Math.max(0, value - PAGE_SIZE));
            }}>Trước</button>
            <button type="button" className="button button--quiet" disabled={loading || offset + PAGE_SIZE >= result.total} onClick={() => {
              setLoading(true); setError(""); setOffset((value) => value + PAGE_SIZE);
            }}>Sau</button>
          </div>
        </footer>
      </section>
    </section>
  );
}
