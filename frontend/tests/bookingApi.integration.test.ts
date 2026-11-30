import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getBookableRooms,
  getBookingAvailability,
  createBooking,
} from "../src/services/bookingApi";
import {
  cancelBooking,
  createCheckInToken,
  getBookings,
  requestApi,
  saveAccessToken,
} from "../src/services/api.js";

const reply = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("Real booking API contract", () => {
  it("loads topic rooms and availability through the authenticated API", async () => {
    const room = {
      id: 8,
      room_type: "topic_room",
      is_active: true,
      code: "PCD2",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply({ items: [room] }))
      .mockResolvedValueOnce(
        reply({ room_id: 8, date: "2026-12-02", slots: [] }),
      );
    vi.stubGlobal("fetch", fetchMock);
    saveAccessToken("test-access-token");
    expect(await getBookableRooms("CS1")).toEqual([room]);
    await getBookingAvailability(8, "2026-12-02");
    expect(fetchMock.mock.calls[0][0]).toContain(
      "rooms?limit=100&campus_code=CS1&room_type=topic_room",
    );
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-access-token",
    );
    expect(fetchMock.mock.calls[1][0]).toContain(
      "bookings/availability?room_id=8&date=2026-12-02",
    );
  });

  it("sends student code and purpose, then lists, issues QR and cancels", async () => {
    const item = { id: 42, student_code: "00123", purpose: "group" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(item, 201))
      .mockResolvedValueOnce(reply({ items: [item] }))
      .mockResolvedValueOnce(
        reply({ booking_id: 42, qr_token: "signed-token" }, 201),
      )
      .mockResolvedValueOnce(reply(null, 204));
    vi.stubGlobal("fetch", fetchMock);
    saveAccessToken("test-access-token");
    await createBooking({
      roomId: 8,
      startsAt: "2026-12-02T05:30:00Z",
      endsAt: "2026-12-02T07:30:00Z",
      participantCount: 2,
      studentCode: "00123",
      purpose: "group",
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      room_id: 8,
      starts_at: "2026-12-02T05:30:00Z",
      ends_at: "2026-12-02T07:30:00Z",
      participant_count: 2,
      student_code: "00123",
      purpose: "group",
    });
    expect(await getBookings()).toEqual([item]);
    expect((await createCheckInToken(42)).qr_token).toBe("signed-token");
    await cancelBooking(42);
    expect(fetchMock.mock.calls[3][1].method).toBe("DELETE");
  });

  it("surfaces structured field validation errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          reply(
            {
              detail: [
                { loc: ["body", "student_code"], msg: "Digits required" },
              ],
            },
            422,
          ),
        ),
    );
    await expect(requestApi("bookings")).rejects.toThrow(
      "student_code: Digits required",
    );
  });
});
