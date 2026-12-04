import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MyBookingsPage, {
  canCancelBooking,
} from "../src/pages/MyBookingsPage.tsx";
import {
  cancelBooking,
  createCheckInToken,
  getBookings,
} from "../src/services/api.js";
vi.mock("../src/auth/AuthContext.jsx", () => ({
  useAuth: () => ({
    user: { display_name: "Sinh viên UTH", email: "student@example.edu" },
  }),
}));
vi.mock("../src/services/api.js", () => ({
  getBookings: vi.fn(),
  cancelBooking: vi.fn(),
  createCheckInToken: vi.fn(),
  isMockEnabled: () => false,
}));
const booking = (status = "booked", minutes = 90, id = 1) => ({
  id,
  status,
  starts_at: new Date(Date.now() + minutes * 60_000).toISOString(),
  ends_at: new Date(Date.now() + (minutes + 120) * 60_000).toISOString(),
  participant_count: 4,
  room: { name: `Phòng ${id}`, code: `PCD${id}`, campus_code: "CS1" },
});
function mount() {
  return render(
    <MemoryRouter>
      <MyBookingsPage />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.mocked(getBookings).mockResolvedValue([
    booking(),
    booking("checked_in", -30, 2),
    booking("no_show", -1440, 3),
    booking("cancelled", -2880, 4),
  ]);
  vi.mocked(createCheckInToken).mockResolvedValue({
    booking_id: 1,
    qr_token: "test-token",
    expires_at: new Date(Date.now() + 120 * 60_000).toISOString(),
  });
  vi.mocked(cancelBooking).mockResolvedValue(undefined);
});
describe("MyBookingsPage", () => {
  it("copies the actual check-in token, not the display ticket number", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sao chép mã check-in" }, { timeout: 5000 }));
    await screen.findByText("Đã sao chép mã check-in.");
    expect(writeText).toHaveBeenCalledWith("test-token");
    expect((screen.getByRole("textbox", { name: "Mã xác nhận nhận phòng" }) as HTMLTextAreaElement).value).toBe("test-token");
  });

  it("keeps the token selectable when automatic clipboard access fails", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("Clipboard denied")) },
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sao chép mã check-in" }, { timeout: 5000 }));
    await screen.findByText(/Không thể sao chép tự động/);
    expect((screen.getByRole("textbox", { name: "Mã xác nhận nhận phòng" }) as HTMLTextAreaElement).value).toBe("test-token");
  });

  it("shows booking statuses and an active QR", async () => {
    mount();
    expect(
      await screen.findByRole("img", { name: "Mã QR check-in" }),
    ).toBeTruthy();
    expect(screen.getAllByText("Đã check-in").length).toBeGreaterThan(0);
    expect(screen.getByText("Không đến")).toBeTruthy();
    expect(screen.getAllByText("Đã hủy").length).toBeGreaterThan(0);
  });
  it("enforces the exact 30-minute boundary", () => {
    const now = Date.now();
    const item = booking();
    item.starts_at = new Date(now + 30 * 60_000).toISOString();
    expect(canCancelBooking(item, now)).toBe(true);
    expect(canCancelBooking(item, now + 1)).toBe(false);
    expect(canCancelBooking({ ...item, status: "checked_in" }, now)).toBe(
      false,
    );
  });
  it("hides cancellation inside 30 minutes", async () => {
    vi.mocked(getBookings).mockResolvedValue([booking("booked", 29)]);
    mount();
    await screen.findByText(
      "Đã qua hạn hủy trực tuyến (30 phút trước giờ bắt đầu). Vui lòng liên hệ thủ thư.",
    );
    expect(
      screen.queryByRole("button", { name: /Hủy đặt phòng này/ }),
    ).toBeNull();
  });
  it("requires confirmation before cancelling", async () => {
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: /Hủy đặt phòng này/ }),
    );
    expect(cancelBooking).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Xác nhận hủy",
      }),
    );
    await screen.findByText("Đã hủy lượt đặt. Phòng đã được giải phóng.");
    expect(cancelBooking).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("img", { name: "Mã QR check-in" })).toBeNull();
  });
  it("keeps the booking and displays API cancellation errors", async () => {
    vi.mocked(cancelBooking).mockRejectedValueOnce(
      new Error("Không thể hủy lúc này"),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: /Hủy đặt phòng này/ }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Xác nhận hủy",
      }),
    );
    await waitFor(() =>
      expect(
        within(screen.getByRole("dialog")).getByRole("alert").textContent,
      ).toContain("Không thể hủy lúc này"),
    );
  });
  it("does not show QR for checked-in bookings", async () => {
    vi.mocked(getBookings).mockResolvedValue([booking("checked_in")]);
    mount();
    await screen.findByText("Không có mã QR khả dụng");
    expect(createCheckInToken).not.toHaveBeenCalled();
  });
  it("shows an empty state", async () => {
    vi.mocked(getBookings).mockResolvedValue([]);
    mount();
    expect(await screen.findByText("Bạn chưa có lượt đặt nào")).toBeTruthy();
  });
});
