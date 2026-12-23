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
  createCheckInFallbackCode,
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
  createCheckInFallbackCode: vi.fn(),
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
    valid_from: new Date(Date.now() + 90 * 60_000).toISOString(),
    expires_at: new Date(Date.now() + 120 * 60_000).toISOString(),
  });
  vi.mocked(createCheckInFallbackCode).mockResolvedValue({
    booking_id: 1,
    fallback_code: "A7K2P",
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
  });
  vi.mocked(cancelBooking).mockResolvedValue(undefined);
});
describe("MyBookingsPage", () => {
  it("shows a short backup code with the room and booking identifiers", async () => {
    vi.mocked(getBookings).mockResolvedValue([booking("booked", -1)]);
    vi.mocked(createCheckInToken).mockResolvedValue({
      booking_id: 1,
      qr_token: "test-token",
      valid_from: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 14 * 60_000).toISOString(),
      fallback_code: "A7K2P",
      fallback_code_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mount();
    expect(await screen.findByText("A7K2P")).toBeTruthy();
    expect(screen.getByText(/Phòng:/)).toBeTruthy();
    expect(screen.getByText(/ID lượt đặt:/).textContent).toContain("#1");
    fireEvent.click(screen.getByRole("button", { name: "Sao chép mã dự phòng" }));
    await screen.findByText("Đã sao chép mã dự phòng.");
    expect(writeText).toHaveBeenCalledWith("A7K2P");
  });

  it("requests a fallback code on demand during the check-in window", async () => {
    vi.mocked(getBookings).mockResolvedValue([booking("booked", -1)]);
    vi.mocked(createCheckInToken).mockResolvedValue({
      booking_id: 1,
      qr_token: "test-token",
      valid_from: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 14 * 60_000).toISOString(),
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Tạo mã dự phòng" }),
    );
    expect(createCheckInFallbackCode).toHaveBeenCalledWith(1);
    expect(await screen.findByText("A7K2P")).toBeTruthy();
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
  it("enforces the exact check-in deadline", () => {
    const now = Date.now();
    const item = booking();
    item.starts_at = new Date(now + 1).toISOString();
    expect(canCancelBooking(item, now)).toBe(true);
    expect(canCancelBooking(item, now + 1)).toBe(false);
    expect(canCancelBooking({ ...item, status: "checked_in" }, now)).toBe(
      true,
    );
  });
  it("hides cancellation after the check-in deadline", async () => {
    vi.mocked(getBookings).mockResolvedValue([{...booking("booked", 29), checkin_deadline: new Date(Date.now()-1000).toISOString()}]);
    mount();
    await screen.findByText(
      "Đã hết hạn check-in hoặc lượt đang được sử dụng; lượt đang dùng không thể hủy.",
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
