import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RoomRow } from "../pages/DashboardPage.jsx";
import { MemoryRouter } from "react-router-dom";

afterEach(cleanup);

describe("dashboard room density", () => {
  it.each([3, "demo-1"])("does not show per-room editing for room %s", (roomId) => {
    render(<MemoryRouter><RoomRow room={{ room_id: roomId, room_name: "PCD1" }} onSelect={() => {}} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each([
    [0, 60, "Phòng trống", "free", "0%"],
    [30, 60, "Thoáng", "free", "50%"],
    [45, 60, "Khá đông đúc", "busy", "75%"],
    [60, 60, "Hết chỗ", "full", "100%"],
    [100, 60, "Vượt sức chứa", "full", "100%"],
    [null, 60, "Chưa có dữ liệu", "unknown", "0%"],
    [10, 0, "Chưa có dữ liệu", "unknown", "0%"],
    [199, 200, "Khá kín chỗ", "busy", "100%"],
  ])("classifies %s people / %s seats", (count, capacity, label, tone, width) => {
    const { container } = render(
      <RoomRow room={{ current_count: count, capacity, room_name: "Test room" }} onSelect={() => {}} />,
    );
    expect(screen.getByText(label).classList.contains(tone)).toBe(true);
    expect(container.querySelector(".dash-progress").classList.contains(tone)).toBe(true);
    expect(container.querySelector(".dash-progress > i").style.width).toBe(width);
    if (count === 100) expect(screen.getByText("167%")).toBeTruthy();
  });

  it.each([
    [0, 12, "available", "Phòng trống", "free"],
    [0, 12, "awaiting_checkin", "Chờ check-in", "busy"],
    [8, 12, "in_use", "Thoáng", "free"],
  ])("renders booking-tracked topic room status %s/%s (%s)", (count, capacity, bookingStatus, label, tone) => {
    render(
      <MemoryRouter>
        <RoomRow
          room={{
            current_count: count,
            capacity,
            room_name: "Phòng Chuyên Đề 1",
            booking_status: bookingStatus,
          }}
          onSelect={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(label).classList.contains(tone)).toBe(true);
  });
});
