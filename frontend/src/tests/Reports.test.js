import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminBookings } from "../services/api.js";
import {
  loadBookingReport, reportCsv, reportDateKey, reportPreset, reportRangeError, summarizeBookings,
} from "../services/reports.js";

vi.mock("../services/api.js", () => ({ getAdminBookings: vi.fn() }));
const range = { start: "2026-12-02", end: "2026-12-02" };
const booking = (id, status = "booked", starts_at = "2026-12-02T01:00:00Z") => ({
  id, status, room_id: 1, room_code: "PCD1", room_name: "Phòng chuyên đề 1", campus_code: "CS1",
  starts_at, ends_at: new Date(Date.parse(starts_at) + 3_600_000).toISOString(),
});

beforeEach(() => {
  vi.mocked(getAdminBookings).mockReset();
  vi.mocked(getAdminBookings).mockResolvedValue({ items: [], total: 0 });
});

describe("booking reports", () => {
  it("validates real calendar dates and enforces a maximum 31-day inclusive range", () => {
    expect(reportRangeError({ start: "", end: range.end })).not.toBe("");
    expect(reportRangeError({ start: "2026-02-30", end: "2026-03-01" })).not.toBe("");
    expect(reportRangeError({ start: "2026-12-03", end: range.end })).not.toBe("");
    expect(reportRangeError({ start: "2026-12-01", end: "2026-12-31" })).toBe("");
    expect(reportRangeError({ start: "2026-12-01", end: "2027-01-01" })).toContain("31");
  });

  it("calculates presets and dates in Vietnam, not the browser timezone", () => {
    expect(reportDateKey("2026-12-01T18:00:00Z")).toBe("2026-12-02");
    expect(reportPreset("week", "2026-12-06")).toEqual({ start: "2026-11-30", end: "2026-12-06" });
    expect(reportPreset("month", "2026-12-02")).toEqual({ start: "2026-12-01", end: "2026-12-02" });
  });

  it("fetches UTC boundary days and excludes bookings outside Vietnam dates", async () => {
    vi.mocked(getAdminBookings).mockImplementation(async ({ date }) => ({
      items: date === "2026-12-01"
        ? [booking(1, "booked", "2026-12-01T16:59:59Z"), booking(2, "booked", "2026-12-01T17:00:00Z")]
        : [booking(3, "booked", "2026-12-02T16:59:59Z"), booking(4, "booked", "2026-12-02T17:00:00Z")],
      total: 2,
    }));
    const signal = new AbortController().signal;
    const result = await loadBookingReport({ ...range, campusCode: "CS1", signal });
    expect(result.map((item) => item.id)).toEqual([2, 3]);
    expect(getAdminBookings).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-12-01", campusCode: "CS1", signal }));
    expect(getAdminBookings).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-12-02" }));
  });

  it("fetches all pages rather than summarizing only the first 100 records", async () => {
    vi.mocked(getAdminBookings).mockImplementation(async ({ date, offset }) => {
      if (date === "2026-12-01") return { items: [], total: 0 };
      return { items: offset === 0 ? Array.from({ length: 100 }, (_, id) => booking(id)) : [booking(100)], total: 101 };
    });
    expect(await loadBookingReport(range)).toHaveLength(101);
    expect(getAdminBookings).toHaveBeenCalledWith(expect.objectContaining({ offset: 100, limit: 100 }));
  });

  it("rejects incomplete or duplicate data and aborted requests", async () => {
    vi.mocked(getAdminBookings).mockResolvedValue({ items: [], total: 1 });
    await expect(loadBookingReport(range)).rejects.toThrow(/chưa đầy đủ/);
    vi.mocked(getAdminBookings).mockResolvedValue({ items: [booking(1), booking(1)], total: 2 });
    await expect(loadBookingReport(range)).rejects.toThrow(/trùng/);
    const controller = new AbortController();
    controller.abort();
    await expect(loadBookingReport({ ...range, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("computes resolved no-show rates and booked hours without cancelled/no-show durations", () => {
    const result = summarizeBookings([
      booking(1), booking(2, "checked_in"), booking(3, "completed"), booking(4, "cancelled"), booking(5, "no_show"),
    ], range);
    expect(result.total).toBe(5);
    expect(result.checkedIn).toBe(2);
    expect(result.noShowRate).toBeCloseTo(100 / 3);
    expect(result.bookedHours).toBe(3);
    expect(result.days[0]).toMatchObject({ CS1: 5, CS3: 0, total: 5 });
    expect(result.hours[8].count).toBe(5);
    expect(result.rooms[0]).toMatchObject({ total: 5, cancelled: 1, noShow: 1, checkedIn: 2, hours: 3 });
  });

  it("leaves undefined no-show rates unknown and keeps empty chart dates", () => {
    const result = summarizeBookings([], { start: "2026-12-01", end: "2026-12-03" });
    expect(result.noShowRate).toBeNull();
    expect(result.days).toHaveLength(3);
    expect(result.rooms).toEqual([]);
  });

  it("exports UTF-8 CSV with scope metadata and escaped spreadsheet formulas", () => {
    const result = summarizeBookings([{ ...booking(1), room_name: '=HYPERLINK("bad")' }], range);
    const csv = reportCsv(result, { ...range, campusCode: "CS1" });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("2026-12-02");
    expect(csv).toContain("Asia/Ho_Chi_Minh");
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toContain("user_email");
  });
});
