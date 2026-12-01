import { describe, expect, it, vi } from "vitest";
import {
  getBookings,
  getRoomOccupancyStatus,
  saveAccessToken,
  requestApi,
} from "../services/api.js";
import {
  getPersonalDashboard,
  getPreferences,
  updatePreferences,
  updateProfile,
} from "../services/profileApi.js";

const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
describe("connected web API contracts", () => {
  it("loads room status from the room endpoint instead of the aggregate count", async () => {
    const snapshot = {
      rooms: [{ room_id: 1, current_count: 0 }],
      total_rooms: 1,
    };
    const fetchMock = vi.fn().mockResolvedValue(reply(snapshot));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getRoomOccupancyStatus({ campus: "CS1" })).toEqual(snapshot);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/v1/occupancy/rooms/status?campus=CS1",
    );
  });
  it("loads every bookings page, not only the first 100 records", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply({ items: [{ id: 1 }], total: 2 }))
      .mockResolvedValueOnce(reply({ items: [{ id: 2 }], total: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getBookings()).toEqual([{ id: 1 }, { id: 2 }]);
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/v1/bookings?limit=100&offset=1",
    );
  });
  it("uses authenticated persisted profile, preferences and dashboard endpoints", async () => {
    saveAccessToken("integration-token");
    const fetchMock = vi
      .fn()
      .mockImplementation(async () =>
        reply({ reminder: true, release: false }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await getPreferences();
    await updatePreferences({ reminder: true, release: false });
    await updateProfile({ display_name: "An", student_code: "123" });
    await getPersonalDashboard();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/auth/me/preferences",
      "/api/v1/auth/me/preferences",
      "/api/v1/auth/me",
      "/api/v1/dashboard/me",
    ]);
    expect(
      fetchMock.mock.calls.every(
        ([, options]) =>
          options.headers.Authorization === "Bearer integration-token",
      ),
    ).toBe(true);
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      display_name: "An",
      student_code: "123",
    });
    sessionStorage.clear();
  });
  it("shows the backend field errors rather than a generic success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        reply(
          {
            error: {
              code: "validation_error",
              message: "Invalid profile",
              details: [{ field: "student_code", issue: "Digits only" }],
            },
          },
          422,
        ),
      ),
    );
    await expect(
      requestApi("auth/me", { method: "PATCH", body: {} }),
    ).rejects.toThrow("student_code: Digits only");
  });
});
