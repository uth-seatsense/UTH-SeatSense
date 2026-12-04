import { useEffect, useState } from "react";
import { getAuditLogs } from "../services/api.js";

const PAGE_SIZE = 20;

export default function AuditLogsPage() {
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
    <main className="feature-page">
      <header className="feature-heading"><p className="eyebrow">Dành cho thủ thư và quản trị viên</p>
        <h1>Nhật ký chỉnh sửa</h1><p>Dữ liệu được đọc trực tiếp từ nhật ký backend.</p>
      </header>
      <section className="feature-panel">
        <label className="form-field"><span>Lọc theo ID phòng</span>
          <input type="number" min={1} step={1} value={roomId} onChange={(event) => {
            const value = event.target.value;
            if (value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 1)) return;
            if (value === roomId) return;
            setLoading(true); setError("");
            setRoomId(value); setOffset(0);
          }} placeholder="Để trống để xem tất cả" />
        </label>
        <button className="button button--quiet" disabled={loading} type="button" onClick={() => {
          setLoading(true); setError(""); setRetry((value) => value + 1);
        }}>Làm mới nhật ký</button>
        {error && <p role="alert" className="feedback feedback--error">{error}</p>}
        <p role="status">{loading ? "Đang tải nhật ký…" : `${result.total} bản ghi`}</p>
        <div className="librarian-booking-table-wrap">
          <table className="librarian-booking-table">
            <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Thao tác</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead>
            <tbody>
              {!loading && !error && !result.items.length && <tr><td colSpan={5}>Chưa có nhật ký phù hợp.</td></tr>}
              {!loading && !error && result.items.map((log) => <tr key={log.log_id}>
                <td>{new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(log.created_at))}</td>
                <td>{log.actor_id ?? "Hệ thống"}</td><td>{log.action}</td>
                <td>{log.entity_type} #{log.entity_id}</td>
                <td><details><summary>Xem thay đổi</summary><pre className="audit-log-details">{JSON.stringify(log.changes, null, 2)}</pre></details></td>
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
    </main>
  );
}
