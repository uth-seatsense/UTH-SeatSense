import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage from "../pages/ReportsPage.jsx";
import { loadBookingReport, reportDateKey } from "../services/reports.js";

vi.mock("../services/reports.js", async (importOriginal) => ({
  ...await importOriginal(), loadBookingReport: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(loadBookingReport).mockReset();
  const today = reportDateKey();
  vi.mocked(loadBookingReport).mockResolvedValue([{
    id: 1, room_id: 1, room_code: "PCD1", room_name: "Phòng chuyên đề 1", campus_code: "CS1",
    status: "completed", starts_at: `${today}T08:00:00+07:00`, ends_at: `${today}T09:00:00+07:00`,
  }]);
});

describe("reports page", () => {
  it("renders real booking metrics, charts and room breakdown without camera claims", async () => {
    render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    expect(screen.getByRole("heading", { name: "Thống kê & báo cáo" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Xu hướng lượt đặt theo ngày" })).toBeTruthy();
    expect(screen.getByText(/Chưa có dữ liệu lịch sử camera/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Xuất CSV/ }).disabled).toBe(false);
  });

  it("applies campus and date filters explicitly and explains the CS3 empty state", async () => {
    render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    fireEvent.click(within(screen.getByRole("group", { name: "Chọn cơ sở" })).getByRole("button", { name: "Cơ sở 3" }));
    expect(screen.getByRole("button", { name: /Xuất CSV/ }).disabled).toBe(true);
    vi.mocked(loadBookingReport).mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole("button", { name: /Xem báo cáo/ }));
    await screen.findByRole("heading", { name: "Chưa có lượt đặt trong khoảng này" });
    expect(loadBookingReport).toHaveBeenLastCalledWith(expect.objectContaining({ campusCode: "CS3" }));
    expect(screen.getByText(/CS3 là không gian tự học chung/)).toBeTruthy();
  });

  it("blocks invalid ranges before making requests", async () => {
    render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    fireEvent.change(screen.getByLabelText("Từ ngày"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText("Đến ngày"), { target: { value: "2026-03-01" } });
    expect(screen.getByRole("alert").textContent).toContain("31");
    expect(screen.getByRole("button", { name: /Xem báo cáo/ }).disabled).toBe(true);
    expect(loadBookingReport).toHaveBeenCalledTimes(1);
  });

  it("removes stale metrics on failed refresh and allows retry", async () => {
    render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    vi.mocked(loadBookingReport).mockRejectedValueOnce(new Error("Mất kết nối"));
    fireEvent.click(screen.getByRole("button", { name: /Xem báo cáo/ }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Phòng chuyên đề 1")).toBeNull();
    expect(screen.getByRole("button", { name: /Xuất CSV/ }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await screen.findByText("Phòng chuyên đề 1");
  });

  it("downloads the applied report as CSV", async () => {
    const create = vi.fn().mockReturnValue("blob:report-test");
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    fireEvent.click(screen.getByRole("button", { name: /Xuất CSV/ }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.any(Blob)));
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
  });

  it("reports export failures without losing the displayed report", async () => {
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL() { throw new Error("Blocked"); }
    });
    render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    fireEvent.click(screen.getByRole("button", { name: /Xuất CSV/ }));
    expect(screen.getByRole("alert").textContent).toContain("Không thể xuất CSV");
    expect(screen.getByText("Phòng chuyên đề 1")).toBeTruthy();
  });

  it("opens browser printing and aborts in-flight requests on unmount", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { unmount } = render(<ReportsPage />);
    await screen.findByText("Phòng chuyên đề 1");
    fireEvent.click(screen.getByRole("button", { name: /In \/ lưu PDF/ }));
    expect(print).toHaveBeenCalledOnce();
    const signal = vi.mocked(loadBookingReport).mock.calls[0][0].signal;
    unmount();
    expect(signal.aborted).toBe(true);
    print.mockRestore();
  });
});
