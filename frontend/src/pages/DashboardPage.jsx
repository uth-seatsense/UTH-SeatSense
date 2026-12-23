import UpcomingBookings from "../components/UpcomingBookings.jsx";
import AppSidebar from "../components/AppSidebar.tsx";
import AppTopbar from "../components/AppTopbar.tsx";
import RoomManagementDialog from "../components/RoomManagementDialog.jsx";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getCurrentOccupancy, getDashboardSummary, getRoomOccupancyStatus, isMockEnabled } from "../services/api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { isStaffRole } from "../auth/roles.ts";


const REFRESH_INTERVAL = 1_000;
const CS1_AREAS = [
  { room_code: "B301A-L1", room_name: "Khu tự học tầng dưới" },
  { room_code: "B301A-L2", room_name: "Khu tự học tầng trên" },
  { room_code: "PCD1", room_name: "Phòng Chuyên Đề 1" },
  { room_code: "PCD2", room_name: "Phòng Chuyên Đề 2" },
];
const CS1_ROOM_CODES = new Set(CS1_AREAS.map((area) => area.room_code));
const CAMPUSES = {
  cs1: { api: "CS1", label: "Cơ sở 1 (Võ Oanh - B.301A)", short: "Cơ sở 1 (Võ Oanh)" },
  cs3: { api: "CS3", label: "Cơ sở 3 (Tòa K - Lầu 1)", short: "Cơ sở 3 (Tòa K)" },
};
const DEMO_ROOMS = {
  cs1: [
    { room_id: "demo-cs1-1", room_code: "B301A-L1", room_name: "B301A - Lầu 1", capacity: 120, current_count: 48, description: "Bàn rộng cắm sạc điện thoại & laptop", category: "Tự học & Máy tính" },
    { room_id: "demo-cs1-2", room_code: "B301A-L2", room_name: "B301A - Lầu 2", capacity: 80, current_count: 26, description: "Không gian nghiên cứu tài liệu", category: "Đọc sách yên tĩnh" },
    { room_id: "demo-cs1-3", room_code: "PCD1", room_name: "Phòng Chuyên Đề 1", capacity: 12, current_count: 6, description: "Trang bị SmartTV & Bảng viết kính", category: "Học nhóm 10-12 bạn" },
    { room_id: "demo-cs1-4", room_code: "PCD2", room_name: "Phòng Chuyên Đề 2", capacity: 10, current_count: 0, description: "Trang bị màn chiếu tương tác & Wifi tốc độ cao", category: "Học nhóm 8-10 bạn" },
  ],
  cs3: [
    { room_id: "demo-cs3-1", room_code: "CS3-TK1", room_name: "Khu tự học CS3", capacity: 100, current_count: 48, description: "Không gian chung, không áp dụng đặt phòng trước", category: "Tự học & Đọc sách" },
  ],
};
const NOTICES = [
  { title: "Khung giờ đặt phòng", body: "Sáu ca từ 07:30 đến 19:30, mỗi ca 2 giờ.", tone: "info" },
  { title: "Quy định check-in", body: "Ca đặt trước: check-in trong 15 phút trước giờ ca đến giờ bắt đầu. Ca nhận thêm: check-in trong 15 phút từ lúc đặt.", tone: "warning" },
  { title: "Giữ gìn không gian chung", body: "Vui lòng giữ yên tĩnh tại khu vực tự học và trả lại chỗ ngồi gọn gàng.", tone: "success" },
];

function Icon({ children, className = "" }) {
  return <span className={`material-symbols-outlined ${className}`} aria-hidden="true">{children}</span>;
}
function formatTime(value) {
  if (!value) return "Chưa có dữ liệu";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const olderThanDay = Date.now() - date.getTime() > 86_400_000;
  const options = olderThanDay
    ? { dateStyle: "short", timeStyle: "short" }
    : { hour: "2-digit", minute: "2-digit", second: "2-digit" };
  return new Intl.DateTimeFormat("vi-VN", options).format(date);
}
export function getOccupancyConnectionStatus({ error, isLoading, occupancy, updatedAt }) {
  if (error) return { text: "Không thể tải số người hiện tại", className: "error" };
  if (isLoading) return { text: "Đang cập nhật...", className: "loading" };
  if (occupancy?.dataStatus === "disconnected") {
    return { text: `Camera mất kết nối · số cuối cùng ghi nhận ${formatTime(updatedAt)}`, className: "error" };
  }
  if (occupancy?.dataStatus === "stale") {
    return { text: `Dữ liệu đã cũ · cập nhật ${formatTime(updatedAt)}`, className: "stale" };
  }
  return { text: `Cập nhật: ${formatTime(updatedAt)}`, className: "" };
}
function Metric({ label, value, unit, icon, tone, note, progress }) {
  return <section className="dash-metric"><div className="dash-metric-head"><span>{label}</span><Icon className={tone}>{icon}</Icon></div><div className={`dash-metric-value ${tone}`}>{value}<small>{unit}</small></div>{progress != null ? <><span className="dash-density-pill">{progress < 50 ? "Thoáng đãng" : progress < 80 ? "Vừa phải" : "Đông"}</span><div className="dash-progress"><i style={{ width: `${Math.min(progress, 100)}%` }} /></div></> : <p>{note}</p>}</section>;
}
function formatShortTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(date);
}
export function RoomRow({ room, onSelect }) {
  const count = Number.isInteger(room.current_count) ? room.current_count : null;
  const capacity = Number.isInteger(room.capacity) && room.capacity > 0 ? room.capacity : null;
  const percent = count != null && capacity ? Math.round(count / capacity * 100) : null;
  const bookingStatus = room.booking_status;
  const isBookingTracked =
    percent != null &&
    (bookingStatus === "available" ||
      bookingStatus === "awaiting_checkin" ||
      bookingStatus === "in_use");

  let tone;
  let status;
  if (isBookingTracked) {
    if (bookingStatus === "in_use") {
      tone = count >= capacity ? "full" : percent >= 70 ? "busy" : "free";
      status = count > capacity
        ? "Vượt sức chứa"
        : count === capacity
          ? "Hết chỗ"
          : percent >= 90
            ? "Khá kín chỗ"
            : percent >= 70
              ? "Khá đông đúc"
              : percent >= 40
                ? "Thoáng"
                : "Đang sử dụng · Rất thoáng";
    } else if (bookingStatus === "awaiting_checkin") {
      tone = "busy";
      status = "Chờ check-in";
    } else {
      tone = "free";
      status = "Phòng trống";
    }
  } else {
    // Classify using the raw count so rounding cannot turn a nearly full room into a full one.
    const ratio = count != null && capacity ? count / capacity : null;
    tone = ratio == null ? "unknown" : ratio >= 1 ? "full" : ratio >= 0.7 ? "busy" : "free";
    status = ratio == null
      ? room.data_status === "offline" ? "Mất tín hiệu" : room.data_status === "stale" ? "Dữ liệu đã cũ" : "Chưa có dữ liệu"
      : count > capacity
        ? "Vượt sức chứa"
        : count === capacity
          ? "Hết chỗ"
          : count === 0
            ? "Phòng trống"
            : ratio >= 0.9
              ? "Khá kín chỗ"
              : ratio >= 0.7
                ? "Khá đông đúc"
                : ratio >= 0.4
                  ? "Thoáng"
                  : "Rất thoáng";
  }
  const endTimeText =
    isBookingTracked && room.active_booking_ends_at
      ? ` · Đến ${formatShortTime(room.active_booking_ends_at)}`
      : "";
  return <article className="dash-room-row"><div className="dash-room-details"><button className="dash-room-name" type="button" onClick={() => onSelect(room)}><strong>{room.room_name}</strong><span>{room.category ?? room.room_code}</span><small>Sức chứa {capacity ?? "—"} chỗ • {room.description ?? room.room_code}{endTimeText}</small></button></div><div className="dash-room-count"><strong>{count ?? "—"} / {capacity ?? "—"}</strong><span>{percent == null ? "—" : `${percent}%`}</span><div className={`dash-progress ${tone}`}><i style={{ width: `${Math.min(Math.max(percent ?? 0, 0), 100)}%` }} /></div></div><span className={`dash-room-status ${tone}`}>{status}</span></article>;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isStaff = isStaffRole(user?.role);
  const isLibrarian = isStaff;
  const [campus, setCampus] = useState("cs1");
  const [occupancy, setOccupancy] = useState(null);
  const [roomStatus, setRoomStatus] = useState(null);
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const search = "";
  const [roomManagerOpen, setRoomManagerOpen] = useState(false);

  function openRoom(room) {
    if (isStaff) {
      const params = new URLSearchParams();
      if (room.room_id != null && Number.isInteger(Number(room.room_id))) {
        params.set("roomId", String(room.room_id));
      }
      if (room.room_code) params.set("roomCode", room.room_code);
      const query = params.toString();
      navigate(`/librarian/bookings${query ? `?${query}` : ""}`);
      return;
    }
    if (room.room_id != null && Number.isInteger(Number(room.room_id))) {
      navigate(`/rooms/${room.room_id}`);
    }
  }

  function switchCampus(next) {
    if (next === campus) return;
    setCampus(next);
    setOccupancy(null);
    setRoomStatus(null);
    setDashboardSummary(null);
    setError("");
    setDetailError("");
    setSummaryError("");
    setLoading(true);
  }

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timeout;
    const load = async () => {
      const started = performance.now();
      try {
        const [summaryResult, detailResult, operationsResult] = await Promise.allSettled([
          getCurrentOccupancy({ signal: controller.signal, campus: CAMPUSES[campus].api }),
          getRoomOccupancyStatus({ signal: controller.signal, campus: CAMPUSES[campus].api }),
          isStaff ? getDashboardSummary({ signal: controller.signal, campus: CAMPUSES[campus].api }) : Promise.resolve(null),
        ]);
        if (!active) return;
        if (summaryResult.status === "fulfilled") {
          setOccupancy(summaryResult.value);
          setError("");
        } else {
          setError(summaryResult.reason?.message || "Không thể tải số người hiện tại.");
        }
        if (detailResult.status === "fulfilled") {
          setRoomStatus(previous => {
            const next = detailResult.value;
            if (previous && next && JSON.stringify(previous.rooms) === JSON.stringify(next.rooms)) {
              return { ...next, rooms: previous.rooms };
            }
            return next;
          });
          setDetailError("");
        } else {
          setDetailError(detailResult.reason?.message || "Không thể tải chi tiết sức chứa phòng.");
        }
        if (operationsResult.status === "fulfilled") {
          setDashboardSummary(operationsResult.value);
          setSummaryError("");
        } else {
          setSummaryError(operationsResult.reason?.message || "Could not load operational statistics.");
        }
      } finally {
        if (active) {
          setLoading(false);
          // Keep one request batch in flight, including on slow connections.
          const elapsed = performance.now() - started;
          timeout = window.setTimeout(load, Math.max(0, REFRESH_INTERVAL - elapsed));
        }
      }
    };
    load();
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [campus, refreshKey, isStaff]);

  const roomData = roomStatus?.rooms;
  const usingDemo = isMockEnabled() && !roomData?.length;
  const rooms = useMemo(() => {
    const source = roomData?.length ? roomData : usingDemo ? DEMO_ROOMS[campus] : [];
    if (campus !== "cs1") return source;
    const configuredAreas = CS1_AREAS.map((area) => ({
      ...source.find((room) => room.room_code === area.room_code),
      ...area,
    }));
    const additionalRooms = source
      .filter((room) => room.room_id != null && !CS1_ROOM_CODES.has(room.room_code))
      .map((room) => ({
        ...room,
        category: room.category ?? "Phòng bổ sung",
        description:
          room.description ??
          (room.capacity_confirmed === false
            ? "Sức chứa chưa xác nhận"
            : room.room_code),
      }));
    return [...configuredAreas, ...additionalRooms];
  }, [roomData, usingDemo, campus]);
  const visibleRooms = useMemo(() => rooms.filter((room) => `${room.room_name} ${room.room_code} ${room.category ?? ""} ${room.description ?? ""}`.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))), [rooms, search]);
  const countedRooms = rooms.filter((room) => room.capacity_confirmed !== false);
  const capacity = countedRooms.reduce((sum, room) => sum + (room.capacity ?? 0), 0);
  const completeCounts = countedRooms.length > 0 && countedRooms.every((room) => Number.isInteger(room.current_count));
  const hasExcludedRooms = campus === "cs1" && roomStatus?.rooms?.some(
    (room) => !CS1_AREAS.some((area) => area.room_code === room.room_code),
  );
  const present = completeCounts
    ? countedRooms.reduce((sum, room) => sum + room.current_count, 0)
    : hasExcludedRooms || roomData?.some(room => room.count_source === "cv" && room.data_status !== "fresh") ? null : occupancy?.count ?? null;
  const available = completeCounts ? countedRooms.reduce((sum, room) => sum + (room.available_seats ?? Math.max((room.capacity ?? 0) - room.current_count, 0)), 0) : null;
  const density = capacity && present != null ? Math.round(present / capacity * 100) : null;
  const updatedAt = occupancy?.updatedAt ?? roomStatus?.updated_at ?? roomStatus?.last_updated;
  const cameraDisconnected = occupancy?.dataStatus === "disconnected" || roomData?.some(room => room.data_status === "offline");
  const { className: connectionTone, text: connectionText } = getOccupancyConnectionStatus({
    error,
    isLoading: loading,
    occupancy,
    updatedAt,
  });

  return <div className="dashboard-v2 uth-app-shell">
    <AppSidebar />
    <div className="dash-workspace uth-app-workspace"><AppTopbar />
    <main className="dash-main"><div className="dash-heading"><div className="dash-heading-main"><h1>Tổng quan Thư viện UTH</h1><span className={`dash-update ${connectionTone}`} role="status"><i />{connectionText}</span><button className="dash-refresh" type="button" aria-label="Làm mới dữ liệu" onClick={() => setRefreshKey((value) => value + 1)}><Icon>refresh</Icon></button></div><div className="dash-campus-switch" role="group" aria-label="Chọn cơ sở">{Object.entries(CAMPUSES).map(([id, item]) => <button type="button" key={id} className={campus === id ? "selected" : ""} aria-pressed={campus === id} onClick={() => switchCampus(id)}><Icon>domain</Icon>{item.label}</button>)}</div></div>
      {isStaff && <div className="dash-management-actions">
        {isLibrarian && <>
          <Link to="/librarian/bookings" className="dash-room-edit"><Icon>event_note</Icon>Quản lý lượt đặt</Link>
          <Link to="/librarian/checkin" className="dash-room-edit"><Icon>how_to_reg</Icon>Check-in tại quầy</Link>
        </>}
        <button type="button" className="dash-room-edit" aria-haspopup="dialog" onClick={() => setRoomManagerOpen(true)}><Icon>edit</Icon>Chỉnh sửa phòng &amp; sức chứa</button>
      </div>}
      {error && <div className="dash-alert" role="alert"><Icon>error</Icon><span>{error}</span><button type="button" onClick={() => setRefreshKey((value) => value + 1)}>Thử lại</button></div>}{detailError && !error && <div className="dash-alert dash-warning" role="status"><Icon>info</Icon><span>{detailError} {"Số người từ API vẫn hiển thị riêng."}</span></div>}
      <section className="dash-metrics" aria-label="Thống kê thư viện"><Metric label="Sức chứa" value={capacity ? capacity.toLocaleString("vi-VN") : "—"} unit="chỗ" icon="chair_alt" tone="navy" note={campus === "cs1" ? "B301A Lầu 1, Lầu 2 & Chuyên đề" : "Không gian tự học Tòa K"} /><Metric label="Đang có mặt" value={present == null ? "—" : present.toLocaleString("vi-VN")} unit="sinh viên" icon="groups" tone="blue" note={usingDemo ? "AI đếm trực tiếp • dữ liệu mẫu" : cameraDisconnected ? "Camera mất tín hiệu · chưa thể tính tổng" : occupancy?.dataStatus === "stale" ? "Dữ liệu API đã cũ" : `Dữ liệu API cập nhật mỗi ${Math.round(REFRESH_INTERVAL / 1000)} giây`} /><Metric label="Còn trống" value={available != null ? available.toLocaleString("vi-VN") : "—"} unit="chỗ trống" icon="event_seat" tone="green" note={available == null ? "Chưa đủ dữ liệu" : "Sẵn sàng đón tiếp"} /><Metric label="Mật độ trung bình" value={density == null ? "—" : `${density}%`} unit="" icon="speed" tone="navy" progress={density} /></section>
      {isStaff && <section className="dash-metrics" aria-label="Operational statistics" data-testid="dashboard-operations">
        <Metric label="Bookings" value={dashboardSummary?.booking_count?.toLocaleString("vi-VN") ?? "—"} unit="" icon="event" tone="navy" note="Last 7 days" />
        <Metric label="Check-ins" value={dashboardSummary?.checkin_count?.toLocaleString("vi-VN") ?? "—"} unit="" icon="how_to_reg" tone="blue" note="Checked in or completed" />
        <Metric label="No-shows" value={dashboardSummary?.no_show_count?.toLocaleString("vi-VN") ?? "—"} unit="" icon="person_off" tone="red" note="Last 7 days" />
        <Metric label="Utilization" value={dashboardSummary?.utilization_rate == null ? "—" : `${dashboardSummary.utilization_rate}%`} unit="" icon="query_stats" tone="navy" note="Booked room-hours" />
        {summaryError && <p role="alert" className="dash-alert">{summaryError}</p>}
      </section>}
      <div className="dash-content-grid"><section id="dash-areas" className="dash-panel dash-areas-panel"><header className="dash-panel-heading"><div><Icon>analytics</Icon><h2>Mật độ các khu vực — {CAMPUSES[campus].short}</h2></div><span>{rooms.length} khu vực</span></header><p className="dash-panel-intro">Theo dõi tình trạng chỗ ngồi được cập nhật tự động. Chọn một khu vực để xem danh sách phòng phù hợp.</p><div className="dash-room-list">{loading && <p className="dash-no-results">Đang tải dữ liệu khu vực...</p>}{visibleRooms.map((room) => <RoomRow key={room.room_id ?? room.room_code} room={room} onSelect={openRoom} />)}{!visibleRooms.length && <p className="dash-no-results">{rooms.length ? "Không tìm thấy khu vực phù hợp." : loading ? "Đang tải dữ liệu khu vực..." : "Chưa có dữ liệu khu vực."}</p>}</div><div className="dash-compare"><Icon>compare_arrows</Icon><div><strong>Đối chiếu nhanh với {campus === "cs1" ? CAMPUSES.cs3.short : CAMPUSES.cs1.short}</strong><p>Dữ liệu chỗ ngồi và mức sử dụng theo từng cơ sở.</p></div><button type="button" onClick={() => switchCampus(campus === "cs1" ? "cs3" : "cs1")}>Xem cơ sở kia <Icon>arrow_forward</Icon></button></div></section>
      <aside className="dash-right-column"><section className="dash-panel dash-upcoming"><header className="dash-panel-heading"><div><Icon>event_available</Icon><h2>{isLibrarian ? "Quản lý phòng được đặt" : "Lịch đặt phòng sắp tới"}</h2></div><span className="dash-confirmed">{user ? "Tài khoản đã kết nối" : "Cần đăng nhập"}</span></header>{isLibrarian ? <div className="dash-booking-empty"><Icon>event_note</Icon><strong>Theo dõi và xử lý lượt đặt</strong><p>Xem danh sách đặt phòng trên toàn cơ sở, lọc theo ngày và trạng thái, hoặc hủy lượt chưa check-in.</p><Link to="/librarian/bookings" className="dash-primary-link">Mở quản lý lượt đặt</Link></div> : user ? <UpcomingBookings key={user.id ?? user.email} /> : <div className="dash-booking-empty"><Icon>account_circle</Icon><strong>Đăng nhập để xem lịch đặt</strong><p>Lịch đặt và mã check-in sẽ hiển thị tại đây.</p><Link to="/login" state={{ from: { pathname: "/dashboard" } }} className="dash-primary-link">Đăng nhập bằng OTP</Link></div>}{!isLibrarian && <Link to="/my-bookings" className="dash-secondary-link">Mở lịch đặt của tôi <Icon>arrow_forward</Icon></Link>}</section>
      <section id="notices" className="dash-panel dash-notices"><header className="dash-panel-heading"><div><Icon>campaign</Icon><h2>Thông báo thư viện</h2></div><span>Hôm nay</span></header>{NOTICES.map((notice) => <article className={`dash-notice ${notice.tone}`} key={notice.title}><strong>{notice.title}</strong><p>{notice.body}</p></article>)}</section></aside></div>
      <footer className="dash-footer">UTH-SeatSense · Thư viện UTH</footer>
    </main></div>
    {isStaff && roomManagerOpen && <RoomManagementDialog onClose={() => setRoomManagerOpen(false)} onSaved={() => { setRefreshKey((value) => value + 1); }} />}
    </div>;
}




