import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "../pages/DashboardPage.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  getCurrentOccupancy,
  getDashboardSummary,
  getRoomOccupancyStatus,
} from "../services/api.js";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn(() => ({ user: null })) }));
vi.mock("../components/UpcomingBookings.jsx", () => ({
  default: () => <div data-testid="personal-upcoming-bookings" />,
}));
vi.mock("../services/api.js", () => ({
  isMockEnabled: () => false,
  getCurrentOccupancy: vi.fn(),
  getDashboardSummary: vi.fn(),
  getRoomOccupancyStatus: vi.fn(),
}));

describe("live dashboard occupancy", () => {
  beforeEach(() => vi.mocked(useAuth).mockReturnValue({ user: null }));

  it("polls each second without hiding values or overlapping a slow request", async () => {
    vi.useFakeTimers();
    let finish;
    vi.mocked(getCurrentOccupancy).mockReset().mockResolvedValueOnce({ count: 7 })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({ rooms: [] });
    try {
      const page = render(<MemoryRouter><DashboardPage /></MemoryRouter>);
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(getCurrentOccupancy).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      expect(getCurrentOccupancy).toHaveBeenCalledTimes(2);
      expect(screen.getByText("7")).toBeTruthy();
      expect(screen.queryByText(/đang làm mới/i)).toBeNull();
      await act(async () => { finish({ count: 8 }); });
      expect(screen.getByText("8")).toBeTruthy();
      page.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("loads operational metrics for librarians from the dashboard API", async () => {
    vi.mocked(useAuth).mockReturnValue({ user: { role: "librarian" } });
    vi.mocked(getCurrentOccupancy).mockResolvedValue(null);
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({ rooms: [] });
    vi.mocked(getDashboardSummary).mockResolvedValue({
      booking_count: 8,
      checkin_count: 5,
      no_show_count: 1,
      utilization_rate: 25,
    });
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("dashboard-operations").textContent).toContain("8"));
    expect(getDashboardSummary).toHaveBeenCalledWith(expect.objectContaining({ campus: "CS1" }));
    expect(screen.getByText("Bookings").closest("section").textContent).toContain("8");
    expect(screen.getByText("Check-ins").closest("section").textContent).toContain("5");
  });

  it("keeps the student overview without requesting staff operational metrics", async () => {
    vi.mocked(useAuth).mockReturnValue({ user: { role: "student" } });
    vi.mocked(getCurrentOccupancy).mockResolvedValue(null);
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({ rooms: [] });

    render(<MemoryRouter><DashboardPage /></MemoryRouter>);

    expect(screen.getByTestId("personal-upcoming-bookings")).toBeTruthy();
    await waitFor(() => expect(getRoomOccupancyStatus).toHaveBeenCalled());
    expect(getDashboardSummary).not.toHaveBeenCalled();
    expect(screen.queryByTestId("dashboard-operations")).toBeNull();
  });

  it("does not turn unknown people counts into zero or free seats", async () => {
    vi.mocked(getCurrentOccupancy).mockResolvedValue(null);
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({
      rooms: [
        {
          room_id: 1,
          room_name: "Phòng một",
          room_code: "B301A-L1",
          capacity: 40,
          current_count: null,
          available_seats: null,
        },
      ],
    });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    await screen.findByRole("button", { name: /Khu tự học tầng dưới/ });
    expect(
      screen.getByText("Đang có mặt").closest("section").textContent,
    ).toContain("—");
    expect(
      screen.getByText("Còn trống").closest("section").textContent,
    ).toContain("—");
  });

  it("preserves a measured zero rather than showing missing data", async () => {
    vi.mocked(getCurrentOccupancy).mockResolvedValue({
      count: 0,
      updatedAt: new Date().toISOString(),
    });
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({
      rooms: [
        {
          room_id: 1,
          room_name: "Phòng một",
          room_code: "B301A-L1",
          capacity: 40,
          current_count: 0,
          available_seats: 40,
        },
        ...["B301A-L2", "PCD1", "PCD2"].map((room_code) => ({
          room_code, capacity: 0, current_count: 0, available_seats: 0,
        })),
      ],
    });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        screen
          .getByText("Đang có mặt")
          .closest("section")
          .querySelector(".dash-metric-value").textContent,
      ).toBe("0sinh viên"),
    );
    expect(
      screen.getByText("Còn trống").closest("section").textContent,
    ).toContain("40");
  });
  it("shows saved CS1 rooms, excludes unregistered test rows and only counts confirmed capacity", async () => {
    vi.mocked(getCurrentOccupancy).mockResolvedValue({ count: 108 });
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({
      rooms: [
        ...["B301A-L1", "B301A-L2", "PCD1", "PCD2"].map((room_code) => ({
          room_code, room_name: room_code, capacity: 10,
          current_count: 2, available_seats: 8,
        })),
        { room_code: "TEST", room_name: "Phòng test", capacity: 100, current_count: 100 },
        {
          room_id: 99, room_code: "NEW-CS1", room_name: "Phòng mới CS1",
          capacity: 30, capacity_confirmed: false, current_count: null,
        },
      ],
    });
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    await waitFor(() => expect(
      screen.getByText("Đang có mặt").closest("section")
        .querySelector(".dash-metric-value").textContent,
    ).toBe("8sinh viên"));
    expect(screen.queryByRole("button", { name: /Phòng test/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Phòng mới CS1/ })).toBeTruthy();
    for (const name of [
      "Khu tự học tầng dưới", "Khu tự học tầng trên",
      "Phòng Chuyên Đề 1", "Phòng Chuyên Đề 2",
    ]) {
      expect(screen.getByRole("button", { name: new RegExp(name) })).toBeTruthy();
    }
    expect(screen.getByText("5 khu vực")).toBeTruthy();
    expect(screen.getByText("Sức chứa").closest("section")
      .querySelector(".dash-metric-value").textContent).toBe("40chỗ");
  });
});
