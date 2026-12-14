import { useEffect, useState } from "react";
import { calibrateRoomCount, getRooms, startCountingSession } from "../services/api.js";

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
          const active = items.filter(
            (room) =>
              room.is_active &&
              !/\btest\b/i.test(`${room.code ?? ""} ${room.name ?? ""}`),
          );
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
      try {
        await calibrateRoomCount(Number(roomId), Number(count));
      } catch (err) {
        if (err.code !== "session_not_open") throw err;
        await startCountingSession(Number(roomId), Number(count), true);
      }
      setNotice("Đã hiệu chỉnh số đếm. Camera sẽ cập nhật lại sau tối đa 45 giây.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="feature-panel counting-session-panel">
      <details>
        <summary>Hiệu chỉnh số đếm thủ công <span>Tùy chọn</span></summary>
        <p>
          CV tự mở phiên với mốc 0 khi nhận sự kiện vào/ra đầu tiên. Chỉ hiệu
          chỉnh tại đây nếu phòng đã có người khi bắt đầu hoặc số đếm bị lệch.
        </p>
        <form className="feature-form" onSubmit={submit}>
          <label className="form-field">
            <span>Phòng cần hiệu chỉnh</span>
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
            <span>Số người thực tế hiện tại</span>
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
          <button
            className="button button--primary"
            disabled={busy || !roomId || count === ""}
            type="submit"
          >
            {busy ? "Đang hiệu chỉnh..." : "Cập nhật số đếm"}
          </button>
        </form>
      </details>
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
    </section>
  );
}
