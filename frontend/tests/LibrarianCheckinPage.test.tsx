import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LibrarianCheckinPage from "../src/pages/LibrarianCheckinPage";
import { useAuth } from "../src/auth/AuthContext.jsx";
import { librarianCheckIn } from "../src/services/api.js";

vi.mock("../src/auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));
vi.mock("../src/services/api.js", () => ({ librarianCheckIn: vi.fn() }));
vi.mock("../src/components/CountingSessionPanel.jsx", () => ({
  default: () => <section>Counting sessions</section>,
}));

beforeEach(() => {
  vi.mocked(useAuth, { partial: true }).mockReturnValue({ user: { role: "librarian" } });
  vi.mocked(librarianCheckIn).mockReset();
});

function submit(code = "v1.valid-code") {
  fireEvent.change(screen.getByRole("spinbutton", { name: "ID lượt đặt" }), {
    target: { value: "42" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Mã xác nhận nhận phòng" }), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole("button", { name: "Xác minh check-in" }));
}

describe("manual check-in", () => {
  it.each(["librarian", "admin"])("allows %s to verify and displays success", async (role) => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({ user: { role } });
    vi.mocked(librarianCheckIn).mockResolvedValue({
      booking_id: 42, checked_in_at: "2026-12-04T03:00:00Z",
    });
    render(<LibrarianCheckinPage />);
    submit("  v1.valid-code  ");
    expect((await screen.findByRole("status")).textContent).toContain("#42");
    expect(librarianCheckIn).toHaveBeenCalledWith({ bookingId: 42, manualCode: "v1.valid-code" });
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  });

  it.each(["student", "unknown", undefined])("blocks role %s without a verification form", (role) => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({ user: role ? { role } : null });
    render(<LibrarianCheckinPage />);
    expect(screen.queryByRole("button", { name: "Xác minh check-in" })).toBeNull();
    expect(librarianCheckIn).not.toHaveBeenCalled();
  });

  it.each([
    "Mã QR không hợp lệ.",
    "Mã check-in đã hết hạn.",
    "Mã check-in đã được sử dụng.",
    "Chưa đến thời gian check-in.",
    "Đã hết thời gian check-in.",
    "Không tìm thấy lượt đặt.",
    "Không thể kết nối máy chủ.",
  ])("shows API failure: %s", async (message) => {
    vi.mocked(librarianCheckIn).mockRejectedValue(new Error(message));
    render(<LibrarianCheckinPage />);
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(screen.queryByRole("status")).toBeNull();
    expect((screen.getByRole("button", { name: "Xác minh check-in" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("rejects a display ticket number instead of submitting it as a token", async () => {
    render(<LibrarianCheckinPage />);
    submit("UTH-PASS-42");
    expect((await screen.findByRole("alert")).textContent).toContain("không phải mã check-in");
    expect(librarianCheckIn).not.toHaveBeenCalled();
  });

  it("accepts a scanned JSON payload", async () => {
    vi.mocked(librarianCheckIn).mockResolvedValue({ booking_id: 42, checked_in_at: "2026-12-04T03:00:00Z" });
    render(<LibrarianCheckinPage />);
    submit(JSON.stringify({ booking_id: 42, qr_token: "v1.valid-code" }));
    await screen.findByRole("status");
    expect(librarianCheckIn).toHaveBeenCalledWith({ bookingId: 42, manualCode: "v1.valid-code" });
  });

  it("rejects a QR for another booking", async () => {
    render(<LibrarianCheckinPage />);
    submit(JSON.stringify({ booking_id: 99, qr_token: "v1.valid-code" }));
    expect((await screen.findByRole("alert")).textContent).toContain("không khớp");
    expect(librarianCheckIn).not.toHaveBeenCalled();
  });

  it("disables repeat submissions while verifying", async () => {
    vi.mocked(librarianCheckIn).mockReturnValue(new Promise(() => {}));
    render(<LibrarianCheckinPage />);
    submit();
    expect((screen.getByRole("button", { name: "Đang xác minh…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(librarianCheckIn).toHaveBeenCalledOnce();
  });
});
