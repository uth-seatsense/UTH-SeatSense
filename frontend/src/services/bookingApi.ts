import bookingFixture from "../../mocks/bookings.json";
import { ApiError, isMockEnabled, requestApi } from "./api.js";

export type BookingRoom = {
  amenities?: string[];
  equipment?: { icon: string; label: string }[];
  id: number;
  code: string;
  name: string;
  room_type: string;
  capacity: number;
  campus_code: string | null;
  building: string | null;
  location: string | null;
  is_active: boolean;
};

export type AvailabilitySlot = { starts_at: string; ends_at: string };
export const BOOKING_SLOT_DURATION_MINUTES = 120;
export const BOOKING_SLOT_STARTS = [450, 570, 690, 810, 930, 1050].map((minute) => {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
});
export type BookingRequest = {
  roomId: number;
  startsAt: string;
  endsAt: string;
  participantCount: number;
  studentCode?: string;
  purpose?: "group" | "research" | "discussion";
};

type BookingRecord = {
  id: number;
  room_id: number;
  user_id: number;
  student_code?: string | null;
  purpose?: string | null;
  participant_count: number;
  status: string;
  starts_at: string;
  ends_at: string;
  checkin_at: string | null;
  no_show_at: string | null;
  room: BookingRoom;
};

const mockData = bookingFixture as {
  rooms: { items: BookingRoom[]; limit: number; offset: number; total: number };
  bookings: BookingRecord[];
  rules: { minimum_duration_minutes: number; maximum_duration_minutes: number; maximum_advance_days: number; maximum_per_day: number; gap_minutes: number };
};
const mockBookings = [...mockData.bookings];
const mockUserId = 1;

function libraryDateKey(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function throwMockError(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message);
}

export async function getBookableRooms(campusCode: string, signal?: AbortSignal): Promise<BookingRoom[]> {
  if (isMockEnabled()) {
    return mockData.rooms.items.filter((room) => room.is_active && room.room_type === "topic_room" && room.campus_code === campusCode);
  }
  const response = await requestApi(
    `rooms?limit=100&campus_code=${encodeURIComponent(campusCode)}&room_type=topic_room`,
    { signal },
  );
  return response.items.filter((room: BookingRoom) => room.is_active && room.room_type === "topic_room");
}

function getMockAvailability(roomId: number, date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const now = Date.now();
  const slots: AvailabilitySlot[] = BOOKING_SLOT_STARTS.flatMap((time) => {
    const [hour, minute] = time.split(":").map(Number);
    const start = new Date(year, month - 1, day, hour, minute);
    const end = new Date(start.getTime() + BOOKING_SLOT_DURATION_MINUTES * 60_000);
    if (end.getTime() <= now || end.getTime() - now < 5 * 60_000) return [];
    const occupied = mockBookings.some((booking) => booking.room_id === roomId &&
      ["booked", "checked_in"].includes(booking.status) &&
      start.getTime() < new Date(booking.ends_at).getTime() && end.getTime() > new Date(booking.starts_at).getTime());
    return occupied ? [] : [{ starts_at: start.toISOString(), ends_at: end.toISOString() }];
  });
  return { room_id: roomId, date, slots, gap_minutes: mockData.rules.gap_minutes };
}

export async function getBookingAvailability(roomId: number, date: string, signal?: AbortSignal) {
  if (isMockEnabled()) {
    if (signal?.aborted) throw new DOMException("The request was aborted", "AbortError");
    return getMockAvailability(roomId, date);
  }
  const params = new URLSearchParams({ room_id: String(roomId), date });
  return requestApi(`bookings/availability?${params}`, { signal });
}

export async function createBooking(request: BookingRequest) {
  if (!isMockEnabled()) {
    return requestApi("bookings", {
      method: "POST",
      body: {
        room_id: request.roomId,
        starts_at: request.startsAt,
        ends_at: request.endsAt,
        participant_count: request.participantCount,
        student_code: request.studentCode,
        purpose: request.purpose,
      },
    });
  }

  const room = mockData.rooms.items.find((item) => item.id === request.roomId && item.is_active);
  if (!room || room.room_type !== "topic_room") {
    return throwMockError(422, "room_not_bookable", "Chỉ có thể đặt phòng chuyên đề; khu tự học không nhận đặt chỗ.");
  }
  const start = new Date(request.startsAt);
  const end = new Date(request.endsAt);
  const duration = (end.getTime() - start.getTime()) / 60_000;
  if (duration !== 120 || ![7, 9, 11, 13, 15, 17].includes(start.getHours()) || start.getMinutes() !== 30) {
    return throwMockError(422, "invalid_booking_time", "Chỉ được đặt sáu ca cố định, mỗi ca hai giờ.");
  }
  if (!Number.isInteger(request.participantCount) || request.participantCount < 6 || request.participantCount > room.capacity) {
    return throwMockError(422, "participant_limit_exceeded", "Số thành viên phải từ 6 người đến sức chứa tối đa của phòng.");
  }
  const now = Date.now();
  const shiftEnd = start.getTime() + 2 * 60 * 60_000;
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || shiftEnd <= now) {
    return throwMockError(422, "invalid_booking_time", "Ca đã kết thúc.");
  }
  const today = libraryDateKey(new Date());
  const [year, month, day] = today.split("-").map(Number);
  const latestDate = new Date(Date.UTC(year, month - 1, day + mockData.rules.maximum_advance_days));
  const maxDate = `${latestDate.getUTCFullYear()}-${String(latestDate.getUTCMonth() + 1).padStart(2, "0")}-${String(latestDate.getUTCDate()).padStart(2, "0")}`;
  const startDate = libraryDateKey(start);
  if (startDate < today || startDate > maxDate) {
    return throwMockError(422, "booking_advance_limit", `Chỉ được đặt phòng trong vòng ${mockData.rules.maximum_advance_days} ngày tới.`);
  }

  // Quota is one per library-local booking date; cancelling returns that date's quota.
  const localDate = startDate;
  const dailyCount = mockBookings.filter((booking) => booking.user_id === mockUserId &&
    booking.status !== "cancelled" && libraryDateKey(new Date(booking.starts_at)) === localDate).length;
  if (dailyCount >= 1) {
    return throwMockError(422, "daily_limit_exceeded", "Bạn đã đạt giới hạn đặt phòng trong ngày.");
  }
  const bookingStart = start.getTime() <= now ? now : start.getTime();
  const bookingEnd = shiftEnd;
  if (bookingEnd - now < 5 * 60_000) return throwMockError(422, "booking_too_late", "Đóng đặt ca trong năm phút cuối.");
  const conflicts = mockBookings.some((booking) => booking.room_id === room.id && ["booked", "checked_in"].includes(booking.status) &&
    bookingStart < new Date(booking.ends_at).getTime() && bookingEnd > new Date(booking.starts_at).getTime());
  if (conflicts) {
    return throwMockError(409, "booking_conflict", "Phòng đã có lượt đặt trùng thời gian này.");
  }

  const booking: BookingRecord = {
    id: Math.max(0, ...mockBookings.map((item) => item.id)) + 1,
    room_id: room.id,
    user_id: mockUserId,
    participant_count: request.participantCount,
    student_code: request.studentCode,
    purpose: request.purpose,
    status: "booked",
    starts_at: new Date(bookingStart).toISOString(),
    ends_at: new Date(bookingEnd).toISOString(),
    checkin_at: null,
    no_show_at: null,
    room,
  };
  mockBookings.push(booking);
  return booking;
}
