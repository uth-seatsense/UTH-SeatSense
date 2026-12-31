import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelAdminBooking, createRoom, getAdminBookings, getAuditLogs,
  saveAccessToken, updateRoom,
} from "../services/api.js";

const reply = (body) => new Response(JSON.stringify(body), {
  headers: { "Content-Type": "application/json" },
});

beforeEach(() => { sessionStorage.clear(); });

describe("staff API connections", () => {
  it("sends authenticated room creation and updates without rewriting immutable fields", async () => {
    saveAccessToken("staff-test-token");
    const fetchMock = vi.fn().mockImplementation(async () => reply({ id: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const room = { code: "PCD1", name: "Room", room_type: "topic_room", campus_code: "CS1", capacity: 12 };
    await createRoom(room);
    await updateRoom(1, { capacity: 10, status: "maintenance" });
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
      ["/api/v1/rooms", "POST"], ["/api/v1/rooms/1", "PATCH"],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(room);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ capacity: 10, status: "maintenance" });
    expect(fetchMock.mock.calls.every(([, options]) => options.headers.Authorization === "Bearer staff-test-token")).toBe(true);
    sessionStorage.clear();
  });

  it("connects booking filters, staff cancellation and audit pagination", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => reply({ items: [], total: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    await getAdminBookings({ campusCode: "CS1", roomId: 3, date: "2026-12-03", status: "booked", offset: 20 });
    await cancelAdminBooking(42, "Room maintenance");
    await getAuditLogs({ campusCode: "CS1", roomId: 3, action: "create_booking", entityType: "booking", bookingId: 33, bookingOrder: "asc", offset: 20 });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/admin/bookings?limit=20&offset=20&campus_code=CS1&room_id=3&date=2026-12-03&status=booked",
      "/api/v1/admin/bookings/42/cancel",
      "/api/v1/admin/audit-logs?limit=20&offset=20&campus_code=CS1&room_id=3&action=create_booking&entity_type=booking&booking_id=33&booking_order=asc",
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ reason: "Room maintenance" });
  });
});
