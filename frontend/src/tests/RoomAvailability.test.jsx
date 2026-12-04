import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import RoomAvailability from "../components/RoomAvailability.tsx";
import { getRoomBusyIntervals } from "../services/api.js";

vi.mock("../services/api.js", () => ({ getRoomBusyIntervals: vi.fn() }));

describe("room busy intervals", () => {
  it("shows API intervals and reloads for the selected UTC date", async () => {
    vi.mocked(getRoomBusyIntervals).mockResolvedValue({
      busy_slots: [{ starts_at: "2026-12-03T01:00:00Z", ends_at: "2026-12-03T02:00:00Z" }],
    });
    render(<RoomAvailability roomId={3} />);
    expect(await screen.findByText("01:00 – 02:00")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Ngày xem lịch (UTC)"), {
      target: { value: "2026-12-03" },
    });
    await waitFor(() => expect(getRoomBusyIntervals).toHaveBeenLastCalledWith(
      3, "2026-12-03", expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
  });

  it("reports API failures rather than presenting the room as free", async () => {
    vi.mocked(getRoomBusyIntervals).mockRejectedValue(new Error("Không tải được lịch"));
    render(<RoomAvailability roomId={3} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Không tải được lịch");
    expect(screen.queryByText("Không có khung giờ đã đặt trong ngày.")).toBeNull();
  });
});
