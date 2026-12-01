import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import DashboardPage from "../pages/DashboardPage.jsx";
import {
  getCurrentOccupancy,
  getRoomOccupancyStatus,
} from "../services/api.js";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("../services/api.js", () => ({
  isMockEnabled: () => false,
  getCurrentOccupancy: vi.fn(),
  getRoomOccupancyStatus: vi.fn(),
}));

describe("live dashboard occupancy", () => {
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
