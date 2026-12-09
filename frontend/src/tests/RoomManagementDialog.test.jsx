import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RoomManagementDialog from "../components/RoomManagementDialog.jsx";
import { createRoom, getRooms, updateRoom } from "../services/api.js";

vi.mock("../services/api.js", () => ({
  getRooms: vi.fn(), createRoom: vi.fn(), updateRoom: vi.fn(),
}));

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function () {
    this.setAttribute("open", "");
  } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function () {
    this.removeAttribute("open");
  } });
  getRooms.mockResolvedValue([
    { id: 3, code: "PCD1", name: "Test room", capacity: 12, campus_code: "CS1", room_type: "topic_room", status: "active" },
  ]);
});
afterEach(() => {
  cleanup();
  for (const [name, descriptor] of [["showModal", originalShowModal], ["close", originalClose]]) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else delete HTMLDialogElement.prototype[name];
  }
});

it("edits capacity in a modal and refreshes the dashboard after saving", async () => {
  const onSaved = vi.fn();
  updateRoom.mockResolvedValue({
    id: 3, code: "PCD1", name: "Test room", capacity: 15, campus_code: "CS1", room_type: "topic_room", status: "active",
  });
  render(<MemoryRouter><RoomManagementDialog onClose={vi.fn()} onSaved={onSaved} /></MemoryRouter>);
  expect(screen.getByRole("dialog", { name: "Chỉnh sửa phòng và sức chứa" })).toBeTruthy();
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.click(await screen.findByRole("button", { name: "Chỉnh sửa PCD1 · Test room" }));
  fireEvent.change(screen.getByLabelText("Sức chứa"), { target: { value: "15" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận lưu" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(updateRoom).toHaveBeenCalledWith(3, { name: "Test room", capacity: 15, status: "active" });
});

it("adds a CS1 room to the active room list after creation", async () => {
  const createdRoom = {
    id: 8, code: "CS1-NEW", name: "Phòng mới CS1", capacity: 15,
    campus_code: "CS1", room_type: "free_area", status: "active",
  };
  createRoom.mockResolvedValue(createdRoom);
  render(<MemoryRouter><RoomManagementDialog onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  await screen.findByRole("button", { name: /Chỉnh sửa PCD1/ });
  fireEvent.click(screen.getByRole("button", { name: /Thêm phòng/ }));
  fireEvent.change(screen.getByLabelText("Mã phòng"), { target: { value: createdRoom.code } });
  fireEvent.change(screen.getByLabelText("Tên phòng"), { target: { value: createdRoom.name } });
  fireEvent.change(screen.getByLabelText("Sức chứa"), { target: { value: "15" } });
  fireEvent.click(screen.getByRole("button", { name: "Tạo phòng" }));

  expect(await screen.findByRole("button", { name: /Chỉnh sửa CS1-NEW/ })).toBeTruthy();
  expect(createRoom).toHaveBeenCalledWith({
    code: createdRoom.code,
    name: createdRoom.name,
    capacity: 15,
    room_type: "free_area",
    campus_code: "CS1",
  });
});

it("keeps the room refresh action accessible without showing its label", async () => {
  render(<MemoryRouter><RoomManagementDialog onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  const refreshButton = await screen.findByRole("button", { name: "Tải lại danh sách phòng" });

  expect(refreshButton.textContent).not.toContain("Tải lại");
});

it("rejects a room capacity above 15 before calling the API", async () => {
  render(<MemoryRouter><RoomManagementDialog onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Thêm phòng/ }));
  fireEvent.change(screen.getByLabelText("Mã phòng"), { target: { value: "CS1-NEW" } });
  fireEvent.change(screen.getByLabelText("Tên phòng"), { target: { value: "Phòng mới CS1" } });
  const capacityInput = screen.getByLabelText("Sức chứa");
  expect(capacityInput.getAttribute("max")).toBe("15");
  fireEvent.change(capacityInput, { target: { value: "16" } });
  fireEvent.submit(capacityInput.closest("form"));

  expect((await screen.findByRole("alert")).textContent).toContain("không được vượt quá 15 chỗ");
  expect(createRoom).not.toHaveBeenCalled();
});

it("soft-closes a room after review and removes it from the active list", async () => {
  const onSaved = vi.fn();
  updateRoom.mockResolvedValue({
    id: 3, code: "PCD1", name: "Test room", capacity: 12,
    campus_code: "CS1", room_type: "topic_room", status: "closed",
    is_active: false,
  });
  render(<MemoryRouter><RoomManagementDialog onClose={vi.fn()} onSaved={onSaved} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Ngừng sử dụng PCD1 · Test room" }));
  expect(screen.getByText(/lịch sử đặt và nhật ký vẫn được giữ lại/i)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận lưu" }));

  await screen.findByText(/Đã ngừng sử dụng phòng PCD1/);
  expect(updateRoom).toHaveBeenCalledWith(3, {
    name: "Test room",
    capacity: 12,
    status: "closed",
  });
  expect(screen.queryByRole("button", { name: /Chỉnh sửa PCD1/ })).toBeNull();
  expect(onSaved).toHaveBeenCalledOnce();
});

it("supports closing and Escape, and restores body scrolling on unmount", async () => {
  const onClose = vi.fn();
  const previousOverflow = document.body.style.overflow;
  const { unmount } = render(<MemoryRouter><RoomManagementDialog onClose={onClose} /></MemoryRouter>);
  await screen.findByRole("button", { name: "Chỉnh sửa PCD1 · Test room" });
  fireEvent.click(screen.getByRole("button", { name: "Đóng bảng chỉnh sửa phòng" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
  unmount();
  expect(document.body.style.overflow).toBe(previousOverflow);
});
