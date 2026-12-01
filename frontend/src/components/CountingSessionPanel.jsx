import { useEffect, useState } from "react";
import { getRooms, startCountingSession } from "../services/api.js";

export default function CountingSessionPanel() {
  const [rooms, setRooms] = useState(null);
  const [roomId, setRoomId] = useState("");
  const [count, setCount] = useState("0");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getRooms({ signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) {
          const active = items.filter((room) => room.is_active);
          setRooms(active);
          setRoomId(String(active[0]?.id ?? ""));
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, []);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await startCountingSession(Number(roomId), Number(count));
      setNotice("Đã bắt đầu phiên đếm. Trang Tổng quan sẽ tự cập nhật từ API.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="feature-panel">
      <h2>Khởi tạo phiên đếm người</h2>
      <p>
        Nhập số người thực tế trong phòng để bắt đầu phiên đếm. Phiên trước của
        phòng sẽ kết thúc; sự kiện vào/ra từ camera được cộng vào phiên mới.
      </p>
      <form className="feature-form" onSubmit={submit}>
        <label className="form-field">
          <span>Phòng cần đếm</span>
          <select
            required
            value={roomId}
            onChange={(event) => setRoomId(event.target.value)}
          >
            {!rooms?.length && (
              <option value="">
                {rooms ? "Chưa có phòng" : "Đang tải phòng..."}
              </option>
            )}
            {rooms?.map((room) => (
              <option key={room.id} value={room.id}>
                {room.campus_code} · {room.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Số người thực tế ban đầu</span>
          <input
            type="number"
            min="0"
            max="2147483647"
            step="1"
            required
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="feedback feedback--error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="feedback feedback--success">
            {notice}
          </p>
        )}
        <button
          className="button button--primary"
          disabled={busy || !roomId || count === ""}
          type="submit"
        >
          {busy ? "Đang khởi tạo..." : "Bắt đầu phiên đếm mới"}
        </button>
      </form>
    </section>
  );
}
