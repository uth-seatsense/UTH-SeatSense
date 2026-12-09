import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { createRoom, getRooms, updateRoom } from "../services/api.js";

const EMPTY_ROOM = {
  code: "", name: "", room_type: "free_area", capacity: "",
  campus_code: "CS1", status: "active",
};
const MAX_ROOM_CAPACITY = 15;
const STATUS = { active: "Đang hoạt động", maintenance: "Bảo trì", closed: "Đóng cửa" };

function Icon({ children }) {
  return <span className="material-symbols-outlined" aria-hidden="true">{children}</span>;
}

export default function RoomManagementPage({ onSaved, onBusyChange }) {
  const [searchParams] = useSearchParams();
  const requestedRoomId = searchParams.get("roomId");
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState("");
  const [form, setForm] = useState(EMPTY_ROOM);
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const editorRef = useRef(null);
  const reviewRef = useRef(null);
  const returnFocus = useRef(null);
  const original = rooms.find((room) => String(room.id) === roomId);
  const campuses = [...new Set(["CS1", "CS3", ...rooms.map((room) => room.campus_code)])];

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    const controller = new AbortController();
    getRooms({ signal: controller.signal })
      .then((items) => {
        if (controller.signal.aborted) return;
        setRooms(items);
        const requested = items.find((room) => String(room.id) === requestedRoomId);
        if (requested) {
          setRoomId(String(requested.id));
          setForm({ ...requested, status: requested.status ?? "active" });
          setEditing(true);
          setReviewing(false);
          setError("");
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setLoadError(err.message || "Không tải được danh sách phòng.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry, requestedRoomId]);

  useEffect(() => {
    if (editing) editorRef.current?.focus();
    else returnFocus.current?.focus();
  }, [editing, roomId]);

  useEffect(() => {
    if (reviewing) reviewRef.current?.focus();
  }, [reviewing]);

  function chooseRoom(value, trigger) {
    returnFocus.current = trigger;
    setRoomId(value);
    const room = rooms.find((item) => String(item.id) === value);
    setForm(room ? { ...room, status: room.status ?? "active" } : { ...EMPTY_ROOM });
    setEditing(true);
    setReviewing(false);
    setError("");
    setNotice("");
  }

  function requestRoomClose(room, trigger) {
    returnFocus.current = trigger;
    setRoomId(String(room.id));
    setForm({ ...room, status: "closed" });
    setEditing(true);
    setReviewing(true);
    setError("");
    setNotice("");
  }

  function closeEditor() {
    setEditing(false);
    setReviewing(false);
    setError("");
    returnFocus.current?.focus();
  }

  function field(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setNotice("");
  }

  async function saveRoom() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = { name: form.name.trim(), capacity: Number(form.capacity) };
      const room = roomId
        ? await updateRoom(Number(roomId), { ...payload, status: form.status })
        : await createRoom({
          ...payload, code: form.code.trim(),
          room_type: form.room_type, campus_code: form.campus_code,
        });
      setRooms((current) => [
        ...current.filter((item) => item.id !== room.id),
        ...(room.status === "closed" ? [] : [room]),
      ]);
      setRoomId(String(room.id));
      setForm({ ...room, status: room.status ?? "active" });
      setReviewing(false);
      setNotice(room.status === "closed"
        ? `Đã ngừng sử dụng phòng ${room.code}. Lịch sử được giữ lại.`
        : `Đã lưu phòng ${room.code}. Thay đổi được ghi vào nhật ký.`);
      setEditing(false);
      returnFocus.current?.focus();
      onSaved?.();
    } catch (err) {
      setError(err.message || "Không lưu được phòng. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    const capacity = Number(form.capacity);
    if (capacity > MAX_ROOM_CAPACITY &&
      (!original || capacity !== Number(original.capacity))) {
      setError(`Sức chứa mỗi phòng không được vượt quá ${MAX_ROOM_CAPACITY} chỗ.`);
      return;
    }
    if (original && (Number(form.capacity) !== Number(original.capacity) || form.status !== (original.status ?? "active"))) {
      setReviewing(true);
      setError("");
    } else {
      saveRoom();
    }
  }

  return (
    <main className="feature-page admin-rooms-page">
      <header className="feature-heading admin-page-heading">
        <div>
          <p className="eyebrow">THỦ THƯ / KHÔNG GIAN HỌC TẬP</p>
          <h1>Phòng & sức chứa</h1>
          <p>Xem từng cơ sở. Chọn phòng. Điều chỉnh khi cần.</p>
        </div>
        <button className="button button--primary" disabled={busy || loading || editing} type="button" onClick={(event) => chooseRoom("", event.currentTarget)}><Icon>add</Icon>Thêm phòng</button>
      </header>

      <section className="admin-room-overview" aria-label="Tóm tắt danh sách phòng">
        <div><Icon>domain</Icon><span>Cơ sở trong danh sách<strong>{loading || loadError ? "—" : new Set(rooms.map((room) => room.campus_code)).size}</strong></span></div>
        <div><Icon>meeting_room</Icon><span>Không gian đang hiển thị<strong>{loading || loadError ? "—" : rooms.length}</strong></span></div>
        <div><Icon>event_seat</Icon><span>Sức chứa trong danh sách<strong>{loading || loadError ? "—" : rooms.reduce((sum, room) => sum + Number(room.capacity || 0), 0)}<small> chỗ</small></strong></span></div>
      </section>
      <p className="admin-scope-note">Danh sách tải về chỉ gồm phòng đang hoạt động. Phòng chuyển sang bảo trì hoặc đóng cửa vẫn hiển thị đến khi tải lại.</p>
      {notice && <p className="feedback feedback--success" role="status">{notice}</p>}
      {loadError && <p className="feedback feedback--error" role="alert">{loadError}</p>}

      <div className={`admin-room-grid${editing ? " is-editing" : ""}`}>
        <section className="admin-room-directory" aria-labelledby="admin-room-list-title">
          <div className="admin-directory-heading">
            <div><h2 id="admin-room-list-title">Danh sách không gian</h2><p>Thông tin phòng và sức chứa, không phải số người đang có mặt.</p></div>
            <button className="button button--quiet" type="button" aria-label="Tải lại danh sách phòng" title="Tải lại danh sách phòng" disabled={loading || busy || editing} onClick={() => {
              setLoading(true); setLoadError(""); setNotice(""); setRetry((value) => value + 1);
            }}><Icon>refresh</Icon></button>
          </div>
          {loading ? <p className="admin-empty-state" role="status">Đang tải danh sách phòng…</p> : !loadError && campuses.map((campus) => {
            const campusRooms = rooms.filter((room) => room.campus_code === campus);
            return <section className="admin-campus-group" key={campus} aria-label={`Không gian ${campus}`}>
              <header><span className="admin-campus-mark">{campus}</span><div><h3>{campus === "CS1" ? "Cơ sở 1" : campus === "CS3" ? "Cơ sở 3" : campus}</h3><p>{campusRooms.length} không gian trong danh sách</p></div></header>
              <div className="admin-room-list">
                {campusRooms.map((room) => <article key={room.id} className={`admin-room-card${editing && roomId === String(room.id) ? " is-selected" : ""}`}>
                  <div className="admin-room-card-top"><span className="admin-room-code">{room.code}</span><span className={`admin-room-state state-${room.status ?? "active"}`}>{STATUS[room.status ?? "active"] ?? room.status}</span></div>
                  <h4>{room.name}</h4>
                  <p>{room.room_type === "topic_room" ? "Phòng chuyên đề · Có đặt trước" : "Khu tự học · Không gian chung"}</p>
                  <div className="admin-room-card-footer"><span><Icon>event_seat</Icon><strong>{room.capacity}</strong> chỗ</span><div className="admin-room-card-actions"><button className="button button--quiet" type="button" disabled={busy} aria-label={`Chỉnh sửa ${room.code} · ${room.name}`} onClick={(event) => chooseRoom(String(room.id), event.currentTarget)}><Icon>edit</Icon>Chỉnh sửa</button><button className="button button--quiet" type="button" disabled={busy} aria-label={`Ngừng sử dụng ${room.code} · ${room.name}`} onClick={(event) => requestRoomClose(room, event.currentTarget)}><Icon>block</Icon>Ngừng sử dụng</button></div></div>
                </article>)}
              </div>
              {!campusRooms.length && <p className="admin-empty-state">Chưa có phòng hoạt động trong danh sách cơ sở này.</p>}
            </section>;
          })}
        </section>

        {editing ? <section className="feature-panel admin-room-editor" aria-labelledby="room-editor-title">
          <div className="admin-editor-heading"><div><p className="eyebrow">{roomId ? `CHỈNH SỬA / ${form.code}` : "THÊM KHÔNG GIAN"}</p><h2 ref={editorRef} tabIndex={-1} id="room-editor-title">{roomId ? "Thông tin phòng" : "Tạo phòng mới"}</h2></div><button type="button" className="button button--quiet" disabled={busy} onClick={closeEditor}>Đóng</button></div>
          <p>{roomId ? "Mã phòng, cơ sở và loại phòng được giữ nguyên." : "Điền thông tin để thêm không gian vào cơ sở."}</p>
          {error && <p className="feedback feedback--error" role="alert">{error}</p>}
          <form className="feature-form" onSubmit={submit}>
            <fieldset className="admin-editor-fields" disabled={busy || reviewing}>
              <label className="form-field"><span>Mã phòng</span><input required pattern={".*\\S.*"} maxLength={50} value={form.code} disabled={Boolean(roomId)} onChange={(event) => field("code", event.target.value)} /></label>
              <label className="form-field"><span>Tên phòng</span><input required pattern={".*\\S.*"} maxLength={150} value={form.name} onChange={(event) => field("name", event.target.value)} /></label>
              <label className="form-field"><span>Sức chứa</span><input aria-label="Sức chứa" aria-describedby="room-capacity-help" type="number" min={1} max={Math.max(MAX_ROOM_CAPACITY, Number(original?.capacity) || 0)} step={1} required value={form.capacity} onChange={(event) => field("capacity", event.target.value)} /><small id="room-capacity-help">Tối đa {MAX_ROOM_CAPACITY} chỗ mỗi phòng.</small></label>
              <div className="admin-editor-pair">
                <label className="form-field"><span>Cơ sở</span><select value={form.campus_code} disabled={Boolean(roomId)} onChange={(event) => field("campus_code", event.target.value)}><option value="CS1">Cơ sở 1</option><option value="CS3">Cơ sở 3</option></select></label>
                <label className="form-field"><span>Loại phòng</span><select value={form.room_type} disabled={Boolean(roomId)} onChange={(event) => field("room_type", event.target.value)}><option value="free_area">Khu tự học</option><option value="topic_room">Phòng chuyên đề</option></select></label>
              </div>
              {roomId && <label className="form-field"><span>Trạng thái phòng</span><select value={form.status} onChange={(event) => field("status", event.target.value)}>{Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
            </fieldset>
            {!reviewing && <button className="button button--primary" disabled={busy || loading} type="submit">{busy ? "Đang lưu…" : roomId ? "Lưu thay đổi" : "Tạo phòng"}</button>}
          </form>
          {reviewing && <section className="admin-change-review" aria-labelledby="room-review-title">
            <h3 ref={reviewRef} tabIndex={-1} id="room-review-title">Kiểm tra trước khi lưu</h3>
            <p>Những thông tin sau sẽ được cập nhật cho {form.code}:</p>
            <dl>
              {form.name.trim() !== original?.name && <div><dt>Tên phòng</dt><dd>{original?.name} → {form.name.trim()}</dd></div>}
              {Number(form.capacity) !== Number(original?.capacity) && <div><dt>Sức chứa</dt><dd>{original?.capacity} → <strong>{form.capacity} chỗ</strong></dd></div>}
              {form.status !== (original?.status ?? "active") && <div><dt>Trạng thái</dt><dd>{STATUS[original?.status ?? "active"]} → <strong>{STATUS[form.status]}</strong></dd></div>}
            </dl>
            {form.status === "closed" ? <p>Phòng sẽ bị ẩn khỏi danh sách hoạt động; lịch sử đặt và nhật ký vẫn được giữ lại.</p> : form.status === "maintenance" && <p>Phòng bảo trì sẽ không nằm trong danh sách phòng hoạt động sau khi tải lại.</p>}
            <div className="admin-review-actions"><button className="button button--quiet" type="button" disabled={busy} onClick={() => { setReviewing(false); setError(""); editorRef.current?.focus(); }}>Quay lại sửa</button><button className="button button--primary" type="button" disabled={busy} onClick={saveRoom}>{busy ? "Đang lưu…" : "Xác nhận lưu"}</button></div>
          </section>}
        </section> : <aside className="admin-room-help">
          <Icon>tune</Icon><p className="eyebrow">BẮT ĐẦU TỪ ĐÂU?</p><h2>Đúng không gian.<br />Đúng sức chứa.</h2>
          <ol><li><strong>Chọn cơ sở</strong><span>Tìm phòng trong nhóm CS1 hoặc CS3.</span></li><li><strong>Mở thông tin phòng</strong><span>Bấm “Chỉnh sửa” ngay trên thẻ phòng.</span></li><li><strong>Kiểm tra rồi lưu</strong><span>Xác nhận trước khi đổi sức chứa hoặc trạng thái.</span></li></ol>
          <p className="admin-help-note"><Icon>info</Icon>Số người đang có mặt được xem tại Tổng quan. Trang này quản lý thông tin cố định của phòng.</p>
        </aside>}
      </div>
    </main>
  );
}
