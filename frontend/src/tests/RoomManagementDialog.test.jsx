import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RoomManagementDialog from "../components/RoomManagementDialog.jsx";
import { getRooms, updateRoom } from "../services/api.js";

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
    id: 3, code: "PCD1", name: "Test room", capacity: 20, campus_code: "CS1", room_type: "topic_room", status: "active",
  });
  render(<MemoryRouter><RoomManagementDialog onClose={vi.fn()} onSaved={onSaved} /></MemoryRouter>);
  expect(screen.getByRole("dialog", { name: "Chỉnh sửa phòng và sức chứa" })).toBeTruthy();
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.click(await screen.findByRole("button", { name: "Chỉnh sửa PCD1 · Test room" }));
  fireEvent.change(screen.getByLabelText("Sức chứa"), { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận lưu" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(updateRoom).toHaveBeenCalledWith(3, { name: "Test room", capacity: 20, status: "active" });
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
