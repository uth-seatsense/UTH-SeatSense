import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getApiHealth,
  getCurrentOccupancy,
  isMockEnabled,
} from "../src/services/api.js";

afterEach(() => {
  vi.stubEnv("VITE_USE_MOCK", "false");
});

describe("API with mock toggle", () => {
  it.each([undefined, "false", "", "TRUE", "1"])(
    "calls the real API unless mock is explicitly true (%s)",
    async (setting) => {
      vi.stubEnv("VITE_USE_MOCK", setting);
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: "ok", service: "live-backend" }),
      });
      vi.stubGlobal("fetch", fetchMock);

      expect(isMockEnabled()).toBe(false);
      await expect(getApiHealth()).resolves.toEqual({
        status: "ok", service: "live-backend",
      });
      expect(fetchMock).toHaveBeenCalledWith("/api/v1/health", { signal: undefined });
    },
  );

  it("does not silently replace a real API failure with mock data", async () => {
    vi.stubEnv("VITE_USE_MOCK", "false");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(getCurrentOccupancy()).rejects.toThrow("503");
  });

  it("uses mock data when VITE_USE_MOCK is true", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");

    expect(isMockEnabled()).toBe(true);

    const data = await getCurrentOccupancy();
    expect(data).toBeDefined();
    expect(data.rooms).toBeDefined();
    expect(data.rooms.length).toBeGreaterThan(0);
    expect(data.rooms[0]).toHaveProperty("room_id");
    expect(data.rooms[0]).toHaveProperty("current_count");
  });

  it("mock health check returns ok status", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");

    const health = await getApiHealth();
    expect(health.status).toBe("ok");
    expect(health.service).toBe("backend");
  });
});
