import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CountingSessionPanel from "../components/CountingSessionPanel.jsx";
import { getRooms, startCountingSession } from "../services/api.js";

vi.mock("../services/api.js", () => ({
  getRooms: vi.fn(),
  startCountingSession: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("counting session room selection", () => {
  it("excludes test and inactive rooms and submits the first real room", async () => {
    getRooms.mockResolvedValue([
      { id: 1, code: "TEST", name: "Temporary room", is_active: true },
      { id: 2, code: "TMP", name: "Phòng Test", is_active: true },
      { id: 3, code: "CLOSED", name: "Closed room", is_active: false },
      { id: 4, code: "B301A-L1", name: "Library", campus_code: "CS1", is_active: true },
    ]);
    startCountingSession.mockResolvedValue({});
    render(<CountingSessionPanel />);
    await screen.findByRole("option", { name: "CS1 · Library" });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("combobox").value).toBe("4");
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(startCountingSession).toHaveBeenCalledWith(4, 0));
  });

  it("disables session creation when only test rooms are available", async () => {
    getRooms.mockResolvedValue([
      { id: 1, code: "TEST", name: "Test room", is_active: true },
    ]);
    render(<CountingSessionPanel />);
    await waitFor(() => expect(getRooms).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("option").value).toBe(""));
    expect(screen.getByRole("button").disabled).toBe(true);
    expect(startCountingSession).not.toHaveBeenCalled();
  });
});
