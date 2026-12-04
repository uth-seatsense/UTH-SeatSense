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
  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const gap = mockData.rules.gap_minutes * 60_000;
  const occupied = mockBookings
    .filter((booking) => booking.room_id === roomId && ["booked", "checked_in"].includes(booking.status))
    .map((booking) => ({
      start: Math.max(dayStart.getTime(), new Date(booking.starts_at).getTime() - gap),
      end: Math.min(dayEnd.getTime(), new Date(booking.ends_at).getTime() + gap),
    }))
    .filter((interval) => interval.start < interval.end)
    .sort((a, b) => a.start - b.start);
  const slots: AvailabilitySlot[] = [];
  let cursor = dayStart.getTime();
  for (const interval of occupied) {
    if (interval.start - cursor >= mockData.rules.minimum_duration_minutes * 60_000) {
      slots.push({ starts_at: new Date(cursor).toISOString(), ends_at: new Date(interval.start).toISOString() });
    }
    cursor = Math.max(cursor, interval.end);
  }
  if (dayEnd.getTime() - cursor >= mockData.rules.minimum_duration_minutes * 60_000) {
    slots.push({ starts_at: new Date(cursor).toISOString(), ends_at: new Date(dayEnd).toISOString() });
  }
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
  if (duration < mockData.rules.minimum_duration_minutes || duration > mockData.rules.maximum_duration_minutes) {
    return throwMockError(422, "invalid_booking_duration", `Thời lượng đặt phòng phải từ ${mockData.rules.minimum_duration_minutes} đến ${mockData.rules.maximum_duration_minutes} phút.`);
  }
  if (!Number.isInteger(request.participantCount) || request.participantCount < 7 || request.participantCount > room.capacity) {
    return throwMockError(422, "participant_limit_exceeded", "Số thành viên phải từ 7 người đến sức chứa tối đa của phòng.");
  }
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start <= new Date()) {
    return throwMockError(422, "invalid_booking_time", "Giờ bắt đầu phải nằm trong tương lai.");
  }
  if (start.getTime() > Date.now() + mockData.rules.maximum_advance_days * 86_400_000) {
    return throwMockError(422, "booking_advance_limit", `Chỉ được đặt phòng trong vòng ${mockData.rules.maximum_advance_days} ngày tới.`);
  }

  const dayStart = new Date(start);
  dayStart.setUTCHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const dailyCount = mockBookings.filter((booking) => booking.user_id === mockUserId &&
    ["booked", "checked_in", "completed"].includes(booking.status) &&
    new Date(booking.starts_at) >= dayStart && new Date(booking.starts_at) < dayEnd).length;
  if (dailyCount >= mockData.rules.maximum_per_day) {
    return throwMockError(422, "daily_limit_exceeded", "Bạn đã đạt giới hạn đặt phòng trong ngày.");
  }
  const gap = mockData.rules.gap_minutes * 60_000;
  const conflicts = mockBookings.some((booking) => booking.room_id === room.id && ["booked", "checked_in"].includes(booking.status) &&
    start.getTime() < new Date(booking.ends_at).getTime() + gap && end.getTime() > new Date(booking.starts_at).getTime() - gap);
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
    starts_at: start.toISOString(),
    ends_at: end.toISOString(),
    checkin_at: null,
    no_show_at: null,
    room,
  };
  mockBookings.push(booking);
  return booking;
}
