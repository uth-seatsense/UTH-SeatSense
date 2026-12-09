import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LibrarianBookingsPage from "../pages/LibrarianBookingsPage.jsx";
import { cancelAdminBooking, completeAdminBooking, getAdminBookings } from "../services/api.js";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: () => ({ user: { role: "librarian" } }) }));
vi.mock("../services/api.js", () => ({
  cancelAdminBooking: vi.fn(),
  completeAdminBooking: vi.fn(),
  getAdminBookings: vi.fn(),
}));

const booking = {
  id: 42, room_name: "Phòng chuyên đề 1", room_code: "PCD1", campus_code: "CS1",
  user_display_name: "Sinh viên", user_email: "student@ut.edu.vn",
  starts_at: "2026-12-03T01:00:00Z", ends_at: "2026-12-03T02:00:00Z", status: "booked",
};

beforeEach(() => {
  vi.mocked(getAdminBookings).mockResolvedValue({ items: [booking], total: 21 });
  vi.mocked(cancelAdminBooking).mockResolvedValue({ status: "cancelled" });
  vi.mocked(completeAdminBooking).mockResolvedValue({ status: "completed" });
});

describe("staff booking integration", () => {
  it("focuses the cancellation reason and closes on Escape", async () => {
    render(<MemoryRouter><LibrarianBookingsPage /></MemoryRouter>);
    const cancel = await screen.findByRole("button", { name: "Hủy lượt" });
    cancel.focus();
    fireEvent.click(cancel);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Lý do hủy" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(cancel);
  });

  it("hides stale rows while refreshing and after a failed refresh", async () => {
    render(<MemoryRouter><LibrarianBookingsPage /></MemoryRouter>);
    await screen.findByText("Phòng chuyên đề 1");
    let rejectRefresh;
    vi.mocked(getAdminBookings).mockImplementationOnce(() => new Promise((resolve, reject) => {
      rejectRefresh = reject;
    }));
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    expect(screen.queryByText("Phòng chuyên đề 1")).toBeNull();
    rejectRefresh(new Error("Không thể kết nối"));
    await screen.findByRole("alert");
    expect(screen.queryByText("Phòng chuyên đề 1")).toBeNull();
  });

  it("loads bookings for staff and sends pagination and filters", async () => {
    render(<MemoryRouter><LibrarianBookingsPage /></MemoryRouter>);
    await screen.findByText("Phòng chuyên đề 1");
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() => expect(getAdminBookings).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 20 }),
    ));
    await screen.findByText("Trang 2 / 2");
    fireEvent.change(screen.getByRole("combobox", { name: "Cơ sở" }), { target: { value: "CS1" } });
    await waitFor(() => expect(getAdminBookings).toHaveBeenLastCalledWith(
      expect.objectContaining({ campusCode: "CS1", offset: 0 }),
    ));
  });

  it("requires a reason, confirms staff cancellation and refreshes the list", async () => {
    render(<MemoryRouter><LibrarianBookingsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Hủy lượt" }));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Xác nhận hủy" });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Lý do hủy" }), {
      target: { value: "Phòng cần bảo trì" },
    });
    fireEvent.click(confirm);
    await screen.findByText(/Đã hủy lượt đặt #42/);
    expect(cancelAdminBooking).toHaveBeenCalledWith(42, "Phòng cần bảo trì");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getAdminBookings).toHaveBeenCalledTimes(2);
  });

  it("allows staff to complete a checked-in booking early", async () => {
    vi.mocked(getAdminBookings).mockResolvedValue({
      items: [{ ...booking, status: "checked_in", participant_count: 8 }],
      total: 1,
    });
    render(<MemoryRouter><LibrarianBookingsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Trả phòng sớm" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận trả phòng" }));
    await screen.findByText(/Đã trả phòng sớm cho lượt đặt #42/);
    expect(completeAdminBooking).toHaveBeenCalledWith(42);
    expect(getAdminBookings).toHaveBeenCalledTimes(2);
  });
});
