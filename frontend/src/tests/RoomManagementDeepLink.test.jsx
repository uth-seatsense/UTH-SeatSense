import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import RoomManagementPage from "../pages/RoomManagementPage.jsx";
import { getRooms } from "../services/api.js";

vi.mock("../services/api.js", () => ({
  getRooms: vi.fn(), createRoom: vi.fn(), updateRoom: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(getRooms).mockResolvedValue([
    { id: 3, code: "PCD1", name: "Phòng chuyên đề 1", capacity: 12, campus_code: "CS1", room_type: "topic_room", status: "active" },
    { id: 4, code: "PCD2", name: "Phòng chuyên đề 2", capacity: 10, campus_code: "CS1", room_type: "topic_room", status: "active" },
  ]);
});
afterEach(cleanup);

it("opens and fills the room editor from the dashboard link", async () => {
  render(<MemoryRouter initialEntries={["/admin/rooms?roomId=4"]}><RoomManagementPage /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "Thông tin phòng" })).toBeTruthy();
  expect(screen.getByLabelText("Tên phòng").value).toBe("Phòng chuyên đề 2");
  expect(screen.getByLabelText("Sức chứa").value).toBe("10");
});

it("does not open an editor for an unknown room", async () => {
  render(<MemoryRouter initialEntries={["/admin/rooms?roomId=999"]}><RoomManagementPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole("heading", { name: "Phòng chuyên đề 1" })).toBeTruthy());
  expect(screen.queryByRole("heading", { name: "Thông tin phòng" })).toBeNull();
});
