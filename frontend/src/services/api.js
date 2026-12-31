import {
  getCurrentOccupancy as getCurrentOccupancyData,
  getRooms as getMockRoomsResponse,
  isMockEnabled,
} from "./apiClient.ts";

export {
  getApiHealth,
  getCurrentOccupancy,
  normalizeOccupancy,
  USE_MOCK,
} from "./apiClient.ts";
export { isMockEnabled };
export async function getRoomOccupancyStatus({ signal, campus } = {}) {
  if (!isMockEnabled()) {
    const query = campus ? `?campus=${encodeURIComponent(campus)}` : "";
    return requestApi(`occupancy/rooms/status${query}`, {
      signal,
      authenticated: false,
    });
  }
  const result = await getCurrentOccupancyData({ signal });
  if (!result || !Array.isArray(result.rooms)) return null;

  const rooms =
    campus && result.campus?.toUpperCase() !== campus.toUpperCase()
      ? []
      : result.rooms;
  const updatedAt = result.last_updated ?? result.updatedAt ?? null;
  return {
    ...result,
    rooms,
    total_rooms: rooms.length,
    last_updated: updatedAt,
    updated_at: updatedAt,
  };
}

export function getDashboardSummary({ signal, campus } = {}) {
  const params = new URLSearchParams();
  if (campus) params.set("campus_code", campus);
  const queryString = params.toString();
  const query = queryString ? `?${queryString}` : "";
  return requestApi(`dashboard/summary${query}`, { signal });
}

export function getDashboardPeopleFlow({ startDate, endDate, campusCode, signal }) {
  const params = new URLSearchParams({ start_date: startDate, end_date: endDate });
  if (campusCode) params.set("campus_code", campusCode);
  return requestApi(`dashboard/people-flow?${params}`, { signal });
}

export function getNotifications({ signal } = {}) {
  return requestApi("notifications", { signal });
}

export function markNotificationRead(id) {
  return requestApi(`notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(
  /\/$/,
  "",
);
const AUTH_TOKEN_KEY = "seatsense_access_token";
const API_ERROR_MESSAGES = {
  email_not_allowed: "Email này chưa nằm trong danh sách được phép.",
  otp_resend_too_soon: "Vui lòng đợi trước khi yêu cầu mã OTP mới.",
  invalid_otp: "Mã OTP không đúng hoặc đã hết hạn.",
  email_auth_unavailable: "Đăng nhập OTP chưa được cấu hình trên máy chủ.",
  otp_delivery_failed: "Không gửi được email OTP. Vui lòng thử lại sau.",
  booking_conflict: "Phòng đã có lượt đặt trùng thời gian này.",
  daily_limit_exceeded: "Bạn đã đạt giới hạn đặt phòng trong ngày.",
  room_not_bookable: "Không thể đặt loại không gian này.",
  participant_limit_exceeded: "Số thành viên vượt sức chứa của phòng.",
  invalid_booking_time: "Giờ bắt đầu phải nằm trong tương lai.",
  invalid_booking_duration: "Thời lượng đặt phòng phải từ 30 đến 120 phút.",
  booking_advance_limit: "Chỉ được đặt phòng trong vòng 7 ngày tới.",
  booking_cancel_window_closed: "Đã qua thời hạn hủy lượt đặt trực tuyến.",
  booking_not_active: "Lượt đặt này không còn hoạt động.",
  booking_cancelled: "Lượt đặt đã bị hủy; mã QR và mã dự phòng không còn hiệu lực.",
  booking_no_show: "Lượt đặt đã quá hạn check-in, được ghi nhận vắng mặt và phòng đã được giải phóng.",
  booking_completed: "Lượt đặt đã kết thúc và không thể check-in.",
  checkin_already_used: "Lượt đặt đã check-in. Mỗi lượt chỉ được check-in một lần; mã không thể dùng lại.",
  checkin_window_not_open: "Chưa đến thời điểm mở check-in của lượt đặt.",
  checkin_before_booking_date: "Chưa đến ngày đặt phòng để check-in.",
  checkin_window_closed: "Đã hết giờ check-in; lượt đặt chuyển thành vắng mặt và phòng đã được nhả.",
  invalid_qr_token: "Mã QR không hợp lệ hoặc không khớp với lượt đặt. Hãy quét lại QR của đúng lượt đặt.",
  invalid_manual_code: "Mã check-in dự phòng phải gồm đúng 5 ký tự và còn hiệu lực.",
  manual_code_expired: "Mã dự phòng 5 ký tự đã hết hạn. Hãy tạo mã mới.",
  manual_code_locked: "Đã nhập sai quá số lần cho phép. Vui lòng đợi 5 phút.",
  checkin_token_not_available: "Vui lòng tải lại mã QR rồi thử tạo mã dự phòng.",
  checkin_token_expired: "Mã check-in đã hết hạn.",
  checkin_signing_unavailable: "Hệ thống chưa sẵn sàng xác minh QR. Vui lòng báo thủ thư.",
};

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function getAccessToken() {
  const sharedToken = globalThis.localStorage?.getItem(AUTH_TOKEN_KEY);
  if (sharedToken) return sharedToken;
  const legacyToken = globalThis.sessionStorage?.getItem(AUTH_TOKEN_KEY);
  if (legacyToken) {
    globalThis.localStorage?.setItem(AUTH_TOKEN_KEY, legacyToken);
    globalThis.sessionStorage?.removeItem(AUTH_TOKEN_KEY);
  }
  return legacyToken ?? null;
}

export function saveAccessToken(token) {
  globalThis.localStorage?.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAccessToken() {
  globalThis.localStorage?.removeItem(AUTH_TOKEN_KEY);
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, authenticated?: boolean }} [options]
 * @returns {Promise<any>}
 */
export async function requestApi(
  path,
  { method = "GET", body, signal, authenticated = true } = {},
) {
  const token = getAccessToken();
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (authenticated && token) headers.Authorization = `Bearer ${token}`;

  const fetchOptions = {
    method,
    headers,
    signal,
  };
  if (body !== undefined) {
    fetchOptions.body = JSON.stringify(body);
  }
  const response = await fetch(
    `${API_BASE_URL}/${path.replace(/^\/+/, "")}`,
    fetchOptions,
  );

  if (response.status === 204) {
    if (!response.ok) {
      throw new ApiError(
        response.status,
        "request_failed",
        "Yêu cầu thất bại.",
      );
    }
    return null;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) throw new Error("API không trả về JSON hợp lệ.");
    throw new ApiError(
      response.status,
      "request_failed",
      `Yêu cầu thất bại (HTTP ${response.status}).`,
    );
  }

  if (!response.ok) {
    const detail = payload?.detail ?? payload?.error;
    const code =
      typeof detail === "object" && detail !== null
        ? (detail.code ?? "request_failed")
        : "request_failed";
    // A rejected check-in code does not invalidate the staff login session.
    const isCheckInCodeError = [
      "invalid_qr_token",
      "invalid_manual_code",
      "manual_code_expired",
      "manual_code_locked",
      "checkin_token_expired",
      "checkin_already_used",
    ].includes(code);
    if (response.status === 401 && authenticated && !isCheckInCodeError) {
      globalThis.dispatchEvent?.(new Event("seatsense:unauthorized"));
    }
    const validationMessage = Array.isArray(detail)
      ? detail
          .map(
            (item) =>
              `${item.loc?.slice(1).join(".") || "Dữ liệu"}: ${item.msg}`,
          )
          .join("; ")
      : null;
    const message =
      validationMessage ??
      (typeof detail === "object" && detail !== null
        ? (API_ERROR_MESSAGES[code] ??
          detail.message ??
          `Yêu cầu thất bại (HTTP ${response.status}).`)
        : `Yêu cầu thất bại (HTTP ${response.status}).`);
    const details = detail?.details;
    const fieldErrors = Array.isArray(details)
      ? details.map((item) => `${item.field}: ${item.issue}`).join("; ")
      : null;
    throw new ApiError(
      response.status,
      code,
      fieldErrors ? `${message} ${fieldErrors}` : message,
    );
  }
  return payload;
}

export function requestLoginOtp(email) {
  return requestApi("auth/register", {
    method: "POST",
    body: { email },
    authenticated: false,
  });
}

export function sendChatMessage(message, history = [], { signal } = {}) {
  return requestApi("chat", {
    method: "POST",
    signal,
    body: {
      message: message.trim(),
      history: history
        .filter((item) => ["user", "assistant"].includes(item.role) && item.content.trim())
        .slice(-10)
        .map(({ role, content }) => ({ role, content: content.trim().slice(0, 4000) })),
    },
  });
}

export async function verifyLoginOtp(email, otp) {
  const result = await requestApi("auth/login", {
    method: "POST",
    body: { email, otp },
    authenticated: false,
  });
  saveAccessToken(result.access_token);
  return result.user;
}

export function getCurrentUser({ signal } = {}) {
  const mockEnabled = isMockEnabled();

  if (mockEnabled) {
    try {
      const savedProfile = globalThis.localStorage?.getItem(
        "seatsense_mock_user",
      );
      if (savedProfile) return Promise.resolve(JSON.parse(savedProfile));
    } catch {
      globalThis.localStorage?.removeItem("seatsense_mock_user");
    }
    return Promise.resolve({
      id: 1,
      email: "test@ut.edu.vn",
      display_name: "Test User",
      created_at: new Date().toISOString(),
    });
  }

  return requestApi("auth/me", { signal });
}

export function logout() {
  return requestApi("auth/logout", { method: "POST" });
}

async function getAllPages(path, { signal } = {}) {
  const items = [];
  let offset = 0;
  let total;
  do {
    const separator = path.includes("?") ? "&" : "?";
    const page = await requestApi(
      `${path}${separator}limit=100${offset ? `&offset=${offset}` : ""}`,
      { signal },
    );
    if (!Array.isArray(page?.items))
      throw new Error("API trả về danh sách không hợp lệ.");
    items.push(...page.items);
    offset += page.items.length;
    total = page.total;
    if (!page.items.length || !Number.isInteger(total)) break;
  } while (offset < total);
  return {
    items,
    total: total ?? items.length,
    limit: items.length,
    offset: 0,
  };
}

export async function getRooms({ signal } = {}) {
  const response = isMockEnabled()
    ? await getMockRoomsResponse({ signal })
    : await getAllPages("rooms", { signal });
  const rooms = [...response.items];

  return Object.assign(rooms, {
    items: [...response.items],
    limit: response.limit,
    offset: response.offset,
    total: response.total,
  });
}

export function getTopicRooms(campusCode, { signal } = {}) {
  const campus = encodeURIComponent(campusCode);
  return requestApi(
    `rooms?limit=100&campus_code=${campus}&room_type=topic_room`,
    { signal },
  );
}

export function getAdminBookings({ campusCode, bookingId, roomId, date, startDate, endDate, status, limit = 20, offset = 0, signal } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (campusCode) params.set("campus_code", campusCode);
  if (bookingId) params.set("booking_id", String(bookingId));
  if (roomId) params.set("room_id", String(roomId));
  if (date) params.set("date", date);
  if (startDate) params.set("start_date", startDate);
  if (endDate) params.set("end_date", endDate);
  if (status) params.set("status", status);
  return requestApi(`admin/bookings?${params}`, { signal });
}

export function cancelAdminBooking(bookingId, reason) {
  return requestApi(`admin/bookings/${bookingId}/cancel`, {
    method: "POST",
    body: { reason },
  });
}

export function createRoom(payload) {
  return requestApi("rooms", { method: "POST", body: payload });
}

export function updateRoom(roomId, payload) {
  return requestApi(`rooms/${roomId}`, { method: "PATCH", body: payload });
}

export function getAuditLogs({ campusCode, roomId, action, entityType, bookingId, sortBy, sortOrder, userId, limit = 20, offset = 0, signal } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (campusCode) params.set("campus_code", campusCode);
  if (roomId) params.set("room_id", String(roomId));
  if (action) params.set("action", action);
  if (entityType) params.set("entity_type", entityType);
  if (bookingId) params.set("booking_id", String(bookingId));
  if (sortBy && sortOrder) {
    params.set("sort_by", sortBy);
    params.set("sort_order", sortOrder);
  }
  if (userId) params.set("user_id", String(userId));
  return requestApi(`admin/audit-logs?${params}`, { signal });
}

export function getBookingAvailability(roomId, date, { signal } = {}) {
  const params = new URLSearchParams({ room_id: String(roomId), date });
  return requestApi(`bookings/availability?${params}`, { signal });
}

export function getRoomBusyIntervals(roomId, date, { signal } = {}) {
  const params = new URLSearchParams({ date });
  return requestApi(`rooms/${roomId}/availability?${params}`, { signal });
}

export async function getRoomById(roomId, { signal } = {}) {
  if (isMockEnabled()) {
    const rooms = await getMockRoomsResponse({ signal });
    return rooms.items.find((room) => room.id === roomId);
  }
  return requestApi(`rooms/${roomId}`, { signal });
}

export function getRoomOccupancy(roomId, { signal } = {}) {
  return requestApi(`occupancy/rooms/${roomId}/latest`, { signal });
}

export async function getBookings({ signal } = {}) {
  const result = await getAllPages("bookings", { signal });
  return result.items;
}

export function createBooking({
  roomId,
  startsAt,
  endsAt,
  participantCount,
  studentCode,
  purpose,
}) {
  return requestApi("bookings", {
    method: "POST",
    body: {
      room_id: roomId,
      starts_at: startsAt,
      ends_at: endsAt,
      participant_count: participantCount,
      student_code: studentCode,
      purpose,
    },
  });
}

export function cancelBooking(bookingId) {
  return requestApi(`bookings/${bookingId}`, { method: "DELETE" });
}

export function returnBookingEarly(bookingId) {
  return requestApi(`bookings/${bookingId}/return`, { method: "POST" });
}

export function createCheckInToken(bookingId) {
  return requestApi(`bookings/${bookingId}/check-in-token`, {
    method: "POST",
  });
}

export function createCheckInFallbackCode(bookingId) {
  return requestApi(`bookings/${bookingId}/check-in-code`, {
    method: "POST",
  });
}

export function checkIn({ bookingId, qrToken }) {
  return requestApi("check-in", {
    method: "POST",
    body: { booking_id: bookingId, qr_token: qrToken },
  });
}

export function librarianCheckIn({ bookingId, manualCode, actualParticipantCount, method }) {
  const body = { booking_id: bookingId, manual_code: manualCode };
  if (actualParticipantCount !== undefined && actualParticipantCount !== null) {
    body.actual_participant_count = actualParticipantCount;
  }
  if (method) {
    body.method = method;
  }
  return requestApi("check-in/librarian", {
    method: "POST",
    body,
  });
}

export function completeAdminBooking(bookingId) {
  return requestApi(`admin/bookings/${bookingId}/complete`, {
    method: "POST",
  });
}

export function startCountingSession(roomId, initialCount, manualOverride = false) {
  return requestApi(`occupancy/rooms/${roomId}/counting-sessions`, {
    method: "POST",
    body: { initial_count: initialCount, manual_override: manualOverride },
  });
}

export function calibrateRoomCount(roomId, newCount) {
  return requestApi(`occupancy/rooms/${roomId}/calibrations`, {
    method: "POST",
    body: { new_count: newCount, reason: "Hiệu chỉnh số người thực tế" },
  });
}
