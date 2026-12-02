import { describe, expect, it } from "vitest";
import { getOccupancyConnectionStatus } from "../pages/DashboardPage.jsx";

describe("getOccupancyConnectionStatus", () => {
  it("reports loading while the first request is pending", () => {
    expect(getOccupancyConnectionStatus({ isLoading: true })).toEqual({
      text: "Đang cập nhật...",
      className: "loading",
    });
  });

  it("reports when the API returned no occupancy snapshot", () => {
    expect(getOccupancyConnectionStatus({ isLoading: false, occupancy: null })).toEqual({
      text: "Cập nhật: Chưa có dữ liệu",
      className: "",
    });
  });

  it("reports API errors", () => {
    expect(getOccupancyConnectionStatus({ error: "HTTP 404", isLoading: false })).toEqual({
      text: "Không thể tải số người hiện tại",
      className: "error",
    });
  });

  it("reports live updates when occupancy data is available", () => {
    expect(getOccupancyConnectionStatus({
      isLoading: false,
      occupancy: { count: 0 },
      updatedAt: "2026-11-03T10:45:12+07:00",
    })).toMatchObject({ text: expect.stringContaining("Cập nhật:"), className: "" });
  });

  it("warns when occupancy data is stale", () => {
    expect(getOccupancyConnectionStatus({
      isLoading: false,
      occupancy: { count: 12, dataStatus: "stale" },
      updatedAt: "2026-11-03T10:45:12+07:00",
    })).toMatchObject({ text: expect.stringContaining("Dữ liệu đã cũ"), className: "stale" });
  });

  it("reports an offline occupancy source", () => {
    expect(getOccupancyConnectionStatus({
      isLoading: false,
      occupancy: { count: null, dataStatus: "disconnected" },
      updatedAt: null,
    })).toMatchObject({ text: expect.stringContaining("Camera mất kết nối"), className: "error" });
  });
});
