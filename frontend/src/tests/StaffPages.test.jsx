import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RoomManagementPage from "../pages/RoomManagementPage.jsx";
import AuditLogsPanel from "../components/AuditLogsPanel.jsx";
import { createRoom, getAuditLogs, getRooms, updateRoom } from "../services/api.js";

vi.mock("../services/api.js", () => ({
  createRoom: vi.fn(), getAuditLogs: vi.fn(), getRooms: vi.fn(), updateRoom: vi.fn(),
}));

const room = {
  id: 1, code: "PCD1", name: "Phòng chuyên đề 1",
  capacity: 12, campus_code: "CS1", room_type: "topic_room", status: "active",
};

beforeEach(() => {
  vi.mocked(getRooms).mockResolvedValue([room]);
  vi.mocked(createRoom).mockResolvedValue(room);
  vi.mocked(updateRoom).mockResolvedValue({ ...room, capacity: 10 });
  vi.mocked(getAuditLogs).mockResolvedValue({ items: [], total: 0 });
});

describe("staff pages", () => {
  it("selects a room from the directory and returns to the create form", async () => {
    render(<RoomManagementPage />);
    const card = await screen.findByRole("button", { name: /PCD1.*Phòng chuyên đề 1/ });
    fireEvent.click(card);
    expect(card.closest("article").className).toContain("is-selected");
    expect(screen.getByRole("textbox", { name: "Tên phòng" }).value).toBe(room.name);
    expect(screen.getByRole("spinbutton", { name: "Sức chứa" }).value).toBe("12");
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    fireEvent.click(screen.getByRole("button", { name: /Thêm phòng/ }));
    expect(screen.getByRole("textbox", { name: "Mã phòng" }).disabled).toBe(false);
    expect(screen.getByRole("textbox", { name: "Tên phòng" }).value).toBe("");
    expect(screen.getByRole("button", { name: "Tạo phòng" })).toBeTruthy();
  });

  it("updates a selected room through the API", async () => {
    render(<RoomManagementPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Chỉnh sửa PCD1/ }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Sức chứa" }), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(updateRoom).not.toHaveBeenCalled();
    expect(screen.getByText("Kiểm tra trước khi lưu")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận lưu" }));
    await screen.findByText(/Đã lưu phòng PCD1/);
    expect(updateRoom).toHaveBeenCalledWith(1, {
      name: room.name, capacity: 10, status: "active",
    });
  });

  it("creates a room and displays server errors without reporting success", async () => {
    vi.mocked(createRoom).mockRejectedValue(new Error("Mã phòng đã tồn tại"));
    render(<RoomManagementPage />);
    await screen.findByRole("button", { name: /Chỉnh sửa PCD1/ });
    fireEvent.click(screen.getByRole("button", { name: /Thêm phòng/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Mã phòng" }), { target: { value: "NEW" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Tên phòng" }), { target: { value: "Khu mới" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Sức chứa" }), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo phòng" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Mã phòng đã tồn tại");
    expect(createRoom).toHaveBeenCalledWith({
      code: "NEW", name: "Khu mới", capacity: 15, room_type: "free_area", campus_code: "CS1",
    });
    expect(screen.queryByText(/Đã lưu phòng/)).toBeNull();
  });

  it("keeps the editor hidden initially and groups real rooms by campus", async () => {
    vi.mocked(getRooms).mockResolvedValue([room, {
      ...room, id: 4, code: "CS3-TK1", name: "Khu tự học CS3",
      campus_code: "CS3", room_type: "free_area", capacity: 100,
    }]);
    render(<RoomManagementPage />);
    await screen.findByRole("button", { name: /Chỉnh sửa CS3-TK1/ });
    expect(screen.getByRole("region", { name: "Không gian CS1" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Không gian CS3" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Tên phòng" })).toBeNull();
    expect(screen.getByText("112")).toBeTruthy();
  });

  it("allows returning from status review without saving", async () => {
    render(<RoomManagementPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Chỉnh sửa PCD1/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Trạng thái phòng" }), { target: { value: "maintenance" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(screen.getByRole("heading", { name: "Kiểm tra trước khi lưu" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Quay lại sửa" }));
    expect(updateRoom).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "Trạng thái phòng" }).value).toBe("maintenance");
  });

  it("shows a load error with retry instead of inventing room totals", async () => {
    vi.mocked(getRooms).mockRejectedValueOnce(new Error("Mất kết nối"));
    render(<RoomManagementPage />);
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: /Chỉnh sửa PCD1/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Tải lại/ }));
    await screen.findByRole("button", { name: /Chỉnh sửa PCD1/ });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("loads filtered audit logs and paginates", async () => {
    vi.mocked(getAuditLogs).mockResolvedValue({ items: [{
      log_id: 2, action: "manual_checkin", actor_id: 2,
      actor_name: "Librarian Test", entity_type: "booking", entity_id: 1,
      changes: {
        status: { old: "booked", new: "checked_in" },
        notification_type: "booking_created",
      },
      created_at: "2026-12-02T04:00:00Z",
    }, {
      log_id: 1, action: "staff_cancel_booking", actor_id: 2,
      actor_name: "Librarian Test", entity_type: "booking", entity_id: 2,
      changes: {
        status: { old: "booked", new: "cancelled" },
        reason: "Không tốt",
      },
      created_at: "2026-12-02T03:00:00Z",
    }], total: 22 });
    render(<AuditLogsPanel />);
    await screen.findByText("Check-in thủ công");
    await screen.findByText("Thủ thư hủy lượt đặt");
    expect(screen.getAllByText("Librarian Test")).toHaveLength(2);
    fireEvent.click(screen.getAllByText(/2 thay đổi/)[0]);
    expect(screen.getByText("Trạng thái: Đã đặt → Đã check-in")).toBeTruthy();
    expect(screen.getByText("Loại thông báo: Đã đặt phòng")).toBeTruthy();
    fireEvent.click(screen.getAllByText(/2 thay đổi/)[1]);
    expect(screen.getByText("Trạng thái: Đã đặt → Đã hủy")).toBeTruthy();
    expect(screen.getByText("Lý do: Không tốt")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() => expect(getAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 10 }),
    ));
    await screen.findByText(/Trang 2\/3/);
    fireEvent.change(screen.getByRole("combobox", { name: "Lọc nhật ký theo phòng" }), {
      target: { value: "1" },
    });
    await waitFor(() => expect(getAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ roomId: "1", offset: 0 }),
    ));
  });

  it("filters audit logs by campus, room and booking id, and toggles booking order", async () => {
    vi.mocked(getRooms).mockResolvedValue([
      room,
      { ...room, id: 2, code: "PCD3", name: "Phòng chuyên đề 3", campus_code: "CS3" },
    ]);
    render(<AuditLogsPanel />);
    const campusSelect = await screen.findByRole("combobox", { name: "Lọc nhật ký theo cơ sở và phòng" });
    fireEvent.change(campusSelect, { target: { value: "CS1" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Lọc nhật ký theo phòng" }), { target: { value: "1" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Lọc theo hoạt động" }), { target: { value: "create_booking" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Lọc theo đối tượng" }), { target: { value: "booking" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Lọc theo mã lượt đặt" }), { target: { value: "#33" } });
    await waitFor(() => expect(getAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ campusCode: "CS1", roomId: "1", action: "create_booking", entityType: "booking", bookingId: 33, bookingOrder: "" }),
    ));
    expect(screen.getByText("Có thể nhập kèm dấu #")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Trường sắp xếp nhật ký" }), { target: { value: "booking_id" } });
    await waitFor(() => expect(getAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ campusCode: "CS1", roomId: "1", action: "create_booking", entityType: "booking", bookingId: 33, bookingOrder: "desc" }),
    ));
    fireEvent.click(screen.getByRole("button", { name: "Sắp xếp mã lượt đặt tăng dần" }));
    await waitFor(() => expect(getAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ campusCode: "CS1", roomId: "1", action: "create_booking", entityType: "booking", bookingId: 33, bookingOrder: "asc" }),
    ));
  });
});
