import { render, screen, waitFor } from "@testing-library/react";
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
vi.mock("../services/api.js", () => ({
  isMockEnabled: () => false,
  getCurrentOccupancy: vi.fn(),
  getDashboardSummary: vi.fn(),
  getRoomOccupancyStatus: vi.fn(),
}));

describe("live dashboard occupancy", () => {
  beforeEach(() => vi.mocked(useAuth).mockReturnValue({ user: null }));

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
    await screen.findByTestId("dashboard-operations");
    expect(getDashboardSummary).toHaveBeenCalledWith(expect.objectContaining({ campus: "CS1" }));
    expect(screen.getByText("Bookings").closest("section").textContent).toContain("8");
    expect(screen.getByText("Check-ins").closest("section").textContent).toContain("5");
  });

  it("does not turn unknown people counts into zero or free seats", async () => {
    vi.mocked(getCurrentOccupancy).mockResolvedValue(null);
    vi.mocked(getRoomOccupancyStatus).mockResolvedValue({
      rooms: [
        {
          room_id: 1,
          room_name: "Phòng một",
          room_code: "R1",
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
    await screen.findByRole("button", { name: /Phòng một/ });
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
          room_code: "R1",
          capacity: 40,
          current_count: 0,
          available_seats: 40,
        },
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
});
