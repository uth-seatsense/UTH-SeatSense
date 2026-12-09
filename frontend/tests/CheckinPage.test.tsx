import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CheckinPage from "../src/pages/CheckinPage.jsx";
import { checkIn } from "../src/services/api.js";

vi.mock("../src/services/api.js", () => ({ checkIn: vi.fn() }));
vi.mock("../src/components/QrScanner.tsx", () => ({
  default: ({ onScan, buttonLabel }: { onScan: (value: string) => void; buttonLabel?: string }) => (
    <button
      type="button"
      onClick={() => onScan(JSON.stringify({ booking_id: 18, qr_token: "v1.student-qr" }))}
    >
      {buttonLabel ?? "Quét bằng camera"}
    </button>
  ),
}));

beforeEach(() => {
  vi.mocked(checkIn).mockReset();
});

describe("CheckinPage auto-submit", () => {
  it("submits automatically as soon as QR scanner reads a valid code", async () => {
    vi.mocked(checkIn).mockResolvedValue({
      booking_id: 18,
      checked_in_at: "2026-12-09T03:00:00Z",
    });

    render(<CheckinPage />);
    fireEvent.click(screen.getByRole("button", { name: "Quét bằng camera" }));

    expect((await screen.findByRole("status")).textContent).toContain("#18");
    expect(checkIn).toHaveBeenCalledWith({
      bookingId: 18,
      qrToken: "v1.student-qr",
    });
  });
});
