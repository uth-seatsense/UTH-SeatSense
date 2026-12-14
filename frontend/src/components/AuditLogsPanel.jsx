import { useEffect, useState } from "react";
import { getAuditLogs } from "../services/api.js";

const PAGE_SIZE = 10;
const ACTION_LABELS = {
  login: "Đăng nhập",
  logout: "Đăng xuất",
  login_failed: "Đăng nhập thất bại",
  profile_update: "Cập nhật hồ sơ",
  notification_preferences_update: "Cập nhật tùy chọn thông báo",
  manual_count_adjustment: "Hiệu chỉnh số đếm thủ công",
  read_notification: "Đọc thông báo",
  staff_cancel_booking: "Hủy lượt đặt",
  manual_checkin: "Check-in thủ công",
  librarian_qr_checkin: "Check-in bằng QR",
  checkin: "Check-in thành công",
  manual_checkin_code_failed: "Mã check-in bị từ chối",
  cancel_booking: "Sinh viên hủy lượt",
  early_release: "Trả phòng sớm",
  staff_early_release: "Thủ thư xác nhận trả phòng",
  no_show: "Đánh dấu vắng mặt",
  auto_complete: "Tự động kết thúc lượt",
  create_booking: "Đặt phòng",
  create_room: "Tạo phòng",
  update_room: "Cập nhật phòng",
};
const ENTITY_LABELS = { booking: "Lượt đặt", room: "Phòng", user: "Tài khoản", auth_session: "Phiên đăng nhập", notification: "Thông báo" };
const HIDDEN_CHANGE_FIELDS = new Set(["building", "location", "ip_address", "user_agent", "role"]);
const FIELD_LABELS = {
  amenities: "Tiện nghi",
  actual_participant_count: "Số người thực tế",
  booking_kind: "Loại lượt đặt",
  campus_code: "Cơ sở",
  capacity: "Sức chứa",
  code: "Mã phòng",
  equipment: "Thiết bị",
  is_active: "Đang hoạt động",
  email: "Email",
  role: "Vai trò",
  notify_reminder: "Nhắc lịch",
  notify_release: "Thông báo trả phòng",
  display_name: "Tên hiển thị",
  student_code: "Mã sinh viên",
  booking_id: "Mã lượt đặt",
  notification_type: "Loại thông báo",
  previous_count: "Số trước hiệu chỉnh",
  new_count: "Số sau hiệu chỉnh",
  kind: "Loại lượt đặt",
  name: "Tên phòng",
  participant_count: "Số thành viên",
  reason: "Lý do",
  released_by: "Người xác nhận trả phòng",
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
const BOOKING_KIND_LABELS = {
  first: "Lượt đầu ca",
  follow_up: "Lượt nối tiếp",
};

const ACTION_ICONS = {
  login: "login",
  logout: "logout",
  login_failed: "gpp_bad",
  profile_update: "manage_accounts",
  notification_preferences_update: "notifications_active",
  manual_count_adjustment: "edit_notifications",
  read_notification: "notifications",
  staff_cancel_booking: "event_busy",
  cancel_booking: "event_busy",
  manual_checkin: "how_to_reg",
  librarian_qr_checkin: "qr_code_scanner",
  checkin: "how_to_reg",
  manual_checkin_code_failed: "gpp_bad",
  early_release: "logout",
  staff_early_release: "logout",
  no_show: "person_off",
  auto_complete: "task_alt",
  create_booking: "event_available",
  create_room: "add_business",
  update_room: "edit",
};

function actionTone(action) {
  if (action === "login") return "success";
  if (action === "login_failed") return "danger";
  if (action === "logout" || action === "manual_count_adjustment") return "warning";
  if (["staff_cancel_booking", "cancel_booking", "manual_checkin_code_failed", "no_show"].includes(action)) return "danger";
  if (["manual_checkin", "librarian_qr_checkin", "checkin", "create_booking", "create_room", "read_notification"].includes(action)) return "success";
  if (["early_release", "staff_early_release", "auto_complete"].includes(action)) return "warning";
  return "neutral";
}

function formatAuditDate(value) {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function formatAuditTime(value) {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function actorInitials(name, id) {
  if (!name) return id == null ? "HT" : `#${id}`;
  return name.trim().split(/\s+/).slice(-2).map((part) => part[0]).join("").toLocaleUpperCase("vi");
}

function formatAuditValue(value, field) {
  if ((field === "kind" || field === "booking_kind") && value != null) {
    return BOOKING_KIND_LABELS[value] || String(value);
  }
  if (field === "status" && (value === null || value === undefined || value === "")) return "Chưa có";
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
  const [userId, setUserId] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getAuditLogs({ roomId, userId, offset, limit: PAGE_SIZE, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message || "Không tải được nhật ký.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [roomId, userId, offset, retry]);

  return (
    <section className="reports-audit-logs" aria-labelledby="audit-logs-title">
      <header className="reports-panel-heading">
        <div>
          <span className="audit-log-eyebrow">KIỂM SOÁT VẬN HÀNH</span>
          <h2 id="audit-logs-title">Nhật ký hoạt động</h2>
          <p>Lịch sử đăng nhập, đăng xuất và các thao tác của từng người dùng, mới nhất trước.</p>
        </div>
        <span className="audit-log-total"><strong>{result.total}</strong> bản ghi</span>
      </header>
      <section className="feature-panel">
        <div className="audit-log-toolbar">
          <div className="audit-log-filter">
            <label htmlFor="audit-room-filter"><span className="material-symbols-outlined" aria-hidden="true">filter_alt</span>Lọc nhật ký theo phòng</label>
            <input id="audit-room-filter" type="number" min={1} step={1} value={roomId} onChange={(event) => {
              const value = event.target.value;
              if (value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 1)) return;
              if (value === roomId) return;
              setLoading(true); setError("");
              setRoomId(value); setOffset(0);
            }} placeholder="Nhập ID phòng · để trống xem tất cả" aria-describedby="audit-room-filter-help" />
            <small id="audit-room-filter-help" className="audit-log-filter-help">Bao gồm thao tác trên phòng và các lượt đặt trong phòng.</small>
          </div>
          <div className="audit-log-filter audit-log-user-filter">
            <label htmlFor="audit-user-filter">Lọc nhật ký theo người dùng</label>
            <input id="audit-user-filter" type="number" min={1} step={1} value={userId} onChange={(event) => {
              const value = event.target.value;
              if (value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 1)) return;
              if (value === userId) return;
              setLoading(true); setError(""); setUserId(value); setOffset(0);
            }} placeholder="ID người dùng · để trống xem tất cả" aria-describedby="audit-user-filter-help" />
            <small id="audit-user-filter-help" className="audit-log-filter-help">ID người dùng hiển thị bên cạnh tên trong nhật ký.</small>
          </div>
          <button className="button button--quiet audit-log-refresh" disabled={loading} type="button" onClick={() => {
            setLoading(true); setError(""); setRetry((value) => value + 1);
          }}>
            <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
            {loading ? "Đang làm mới…" : "Làm mới"}
          </button>
        </div>
        {error && <p role="alert" className="feedback feedback--error">{error}</p>}
        <div className="audit-log-table-wrap">
          <table className="audit-log-table" aria-busy={loading}>
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Người thực hiện</th><th scope="col">Hoạt động & đối tượng</th><th scope="col">Chi tiết</th></tr></thead>
            <tbody>
              {loading && <tr><td className="audit-log-empty" colSpan={4}><span className="material-symbols-outlined" aria-hidden="true">progress_activity</span>Đang tải nhật ký…</td></tr>}
              {!loading && !error && !result.items.length && <tr><td className="audit-log-empty" colSpan={4}><span className="material-symbols-outlined" aria-hidden="true">inbox</span>Chưa có nhật ký phù hợp.</td></tr>}
              {!loading && !error && result.items.map((log) => {
                const changes = formatAuditChanges(log.changes);
                const actorName = log.actor_name || (log.actor_id == null ? "Hệ thống" : `Tài khoản #${log.actor_id}`);
                return <tr key={log.log_id}>
                  <td><time className="audit-log-time" dateTime={log.created_at}><strong>{formatAuditTime(log.created_at)}</strong><span>{formatAuditDate(log.created_at)}</span></time></td>
                  <td><div className="audit-log-actor"><span className={`audit-log-avatar ${log.actor_id == null ? "is-system" : ""}`}>{actorInitials(log.actor_name, log.actor_id)}</span><span><strong>{actorName}</strong>{log.actor_id != null && <small>ID #{log.actor_id}</small>}</span></div></td>
                  <td><div className="audit-log-event"><span className={`audit-log-action audit-log-action--${actionTone(log.action)}`}><span className="material-symbols-outlined" aria-hidden="true">{ACTION_ICONS[log.action] || "history"}</span>{ACTION_LABELS[log.action] || log.action.replace(/_/g, " ")}</span><span className="audit-log-entity">{ENTITY_LABELS[log.entity_type] || log.entity_type || "Đối tượng"} <strong>#{log.entity_id ?? "—"}</strong></span></div></td>
                  <td><details className="audit-log-disclosure"><summary><span className="material-symbols-outlined" aria-hidden="true">subject</span>{changes.length} thay đổi</summary><ul className="audit-log-details">{changes.map((line, index) => <li key={`${log.log_id}-${index}`}>{line}</li>)}</ul></details></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <footer className="librarian-booking-pagination">
          <span>{result.total ? `${offset + 1}–${Math.min(offset + result.items.length, result.total)} trên ${result.total} bản ghi` : "0 bản ghi"} · Trang {Math.floor(offset / PAGE_SIZE) + 1}/{Math.max(1, Math.ceil(result.total / PAGE_SIZE))}</span>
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
