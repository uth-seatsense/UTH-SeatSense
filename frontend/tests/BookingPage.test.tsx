import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import BookingPage from "../src/pages/BookingPage";
import { AuthProvider } from "../src/auth/AuthContext.jsx";
import { ApiError } from "../src/services/api.js";
import * as api from "../src/services/api.js";
import {
  createBooking,
  getBookableRooms,
  getBookingAvailability,
} from "../src/services/bookingApi";

vi.mock("../src/services/bookingApi", () => ({
  BOOKING_SLOT_DURATION_MINUTES: 120,
  BOOKING_SLOT_STARTS: ["07:30", "09:30", "11:30", "13:30", "15:30", "17:30"],
  createBooking: vi.fn(),
  getBookableRooms: vi.fn(),
  getBookingAvailability: vi.fn(),
}));

const rooms = [
  {
    id: 3,
    code: "PCD1",
    name: "Phòng chuyên đề 1",
    room_type: "topic_room",
    capacity: 12,
    campus_code: "CS1",
    building: "K",
    location: "Tầng 3",
    is_active: true,
  },
  {
    id: 4,
    code: "PCD2",
    name: "Phòng chuyên đề 2",
    room_type: "topic_room",
    capacity: 10,
    campus_code: "CS1",
    building: "K",
    location: "Tầng 3",
    is_active: true,
  },
  {
    id: 6,
    code: "KTH",
    name: "Khu tự học",
    room_type: "free_area",
    capacity: 20,
    campus_code: "CS1",
    building: "K",
    location: "Tầng 1",
    is_active: true,
  },
];

function renderBookingPage(path = "/booking") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/booking" element={<BookingPage />} />
          <Route path="/my-bookings" element={<p>Lịch đặt</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function availabilityFor(date: string) {
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(start.getTime() + 86_400_000);
  return {
    room_id: 3,
    date,
    gap_minutes: 15,
    slots: [{ starts_at: start.toISOString(), ends_at: end.toISOString() }],
  };
}

async function chooseAvailableSlot() {
  const dateInput = document.getElementById("booking-date");
  if (!(dateInput instanceof HTMLInputElement))
    throw new Error("Date input not rendered");
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  fireEvent.change(dateInput, { target: { value: date } });
  const [slot] = await screen.findAllByRole("button", { name: /còn trống/ });
  fireEvent.click(slot);
  fireEvent.change(screen.getByRole("textbox", { name: "MSSV người đặt" }), {
    target: { value: "221510500089" },
  });
}

beforeEach(() => {
  vi.mocked(getBookableRooms).mockResolvedValue(rooms as never);
  vi.mocked(getBookingAvailability).mockImplementation(
    async (_roomId, date) => availabilityFor(date) as never,
  );
  vi.mocked(createBooking).mockImplementation(async req => ({id:42, starts_at:req.startsAt, ends_at:req.endsAt} as never));
});

describe("BookingPage", () => {
  it("loads the requested date from a chat calendar link", async () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    renderBookingPage(`/booking?date=${date}`);
    await screen.findByRole("button", { name: /PCD1/ });
    expect((document.getElementById("booking-date") as HTMLInputElement).value).toBe(date);
    await waitFor(() => expect(getBookingAvailability).toHaveBeenCalledWith(
      3, date, expect.any(AbortSignal),
    ));
  });

  it.each(["2030-02-31", "invalid", "2000-01-01", "2099-01-01"])("ignores invalid or out-of-range dates: %s", async (date) => {
    renderBookingPage(`/booking?date=${date}`);
    await screen.findByRole("button", { name: /PCD1/ });
    expect((document.getElementById("booking-date") as HTMLInputElement).value).not.toBe(date);
  });

  it("selects a room requested by the chat booking link", async () => {
    const lookup = vi.spyOn(api, "getRoomById").mockResolvedValue(rooms[1]);
    try {
      renderBookingPage("/booking?roomId=4");
      const button = await screen.findByRole("button", { name: /PCD2/ });
      await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("true"));
      expect(lookup).toHaveBeenCalledWith(4, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    } finally {
      lookup.mockRestore();
    }
  });
  it("allows clearing the participant field without inserting zero", async () => {
    renderBookingPage();
    await screen.findByRole("button", { name: /PCD1/ });
    const input = screen.getByRole("spinbutton", { name: "Số người tham gia" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
    expect(input.validity.valueMissing).toBe(true);
    fireEvent.change(input, { target: { value: "12" } });
    expect(input.value).toBe("12");
    expect(input.getAttribute("aria-invalid")).toBe("false");
  });

  it("removes leading zeroes and submits the numeric participant count", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    const input = screen.getByRole("spinbutton", { name: "Số người tham gia" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "012" } });
    expect(input.value).toBe("12");
    fireEvent.change(input, { target: { value: "0012" } });
    expect(input.value).toBe("12");
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Đặt phòng thành công");
    expect(createBooking).toHaveBeenCalledWith(expect.objectContaining({ participantCount: 12 }));
  });

  it.each([4, 5])("immediately warns for %s students and clears when corrected", async (count) => {
    renderBookingPage();
    await screen.findByRole("button", { name: /PCD1/ });
    const input = screen.getByRole("spinbutton", { name: "Số người tham gia" });
    fireEvent.change(input, { target: { value: String(count) } });
    expect(screen.getByText(
      "Cần ít nhất 6 sinh viên để mượn phòng.",
    )).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("booking-participant-error");
    expect(createBooking).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "7" } });
    expect(screen.queryByText(
      "Cần ít nhất 6 sinh viên để mượn phòng.",
    )).toBeNull();
    expect(input.getAttribute("aria-invalid")).toBe("false");
  });
  it.each([5, 7.5, 13])("rejects an invalid group size: %s", async (count) => {
    renderBookingPage();
    await chooseAvailableSlot();
    const input = screen.getByRole("spinbutton", {
      name: "Số người tham gia",
    }) as HTMLInputElement;
    expect(input.min).toBe("6");
    expect(input.max).toBe("12");
    fireEvent.change(input, { target: { value: String(count) } });
    expect(input.checkValidity()).toBe(false);
    fireEvent.submit(input.closest("form")!);
    expect((await screen.findByRole("alertdialog")).textContent).toContain("6 đến 12");
    expect(createBooking).not.toHaveBeenCalled();
  });
  it("allows a group up to the room capacity", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Số người tham gia" }), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Đặt phòng thành công");
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ participantCount: 12 }),
    );
  });
  it("submits the selected room and shows a success confirmation", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));

    expect((await screen.findByRole("alertdialog")).textContent).toContain(
      "Đặt phòng thành công",
    );
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: 3,
        participantCount: 6,
        studentCode: "221510500089",
        purpose: "group",
      }),
    );
  });

  it("shows a specific conflict response from the booking API", async () => {
    vi.mocked(createBooking).mockRejectedValue(
      new ApiError(
        409,
        "booking_conflict",
        "Phòng đã có lượt đặt trùng thời gian này.",
      ),
    );
    renderBookingPage();
    await chooseAvailableSlot();
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));

    expect((await screen.findByRole("alertdialog")).textContent).toContain(
      "Phòng đã có lượt đặt trùng thời gian này",
    );
  });

  it("shows a specific rule violation returned by the API", async () => {
    vi.mocked(createBooking).mockRejectedValue(
      new ApiError(
        422,
        "participant_limit_exceeded",
        "Số thành viên vượt sức chứa phòng.",
      ),
    );
    renderBookingPage();
    await chooseAvailableSlot();
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));

    expect((await screen.findByRole("alertdialog")).textContent).toContain(
      "Số thành viên vượt sức chứa phòng",
    );
    expect(createBooking).toHaveBeenCalled();
  });

  it("does not show the self-study area as a room that can be booked", async () => {
    renderBookingPage();
    await screen.findByRole("button", { name: /PCD1/ });

    expect(screen.queryByText("Khu tự học")).toBeNull();
    expect(screen.queryByRole("button", { name: /Khu tự học/ })).toBeNull();
  });

  it("shows both topic rooms as separate selectable options", async () => {
    renderBookingPage();
    const firstRoom = await screen.findByRole("button", { name: /PCD1/ });
    const secondRoom = screen.getByRole("button", { name: /PCD2/ });

    expect(firstRoom.getAttribute("aria-pressed")).toBe("true");
    expect(secondRoom.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(secondRoom);
    expect(secondRoom.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the empty state when the selected day has no available window", async () => {
    vi.mocked(getBookingAvailability).mockResolvedValue({
      room_id: 3,
      date: "2026-12-01",
      slots: [],
    } as never);
    renderBookingPage();

    expect(
      await screen.findByText(
        "Không còn khung giờ phù hợp trong ngày đã chọn.",
      ),
    ).toBeTruthy();
  });

  it("shows a network error and lets the student retry", async () => {
    vi.mocked(getBookableRooms)
      .mockRejectedValueOnce(new Error("Backend chưa phản hồi"))
      .mockResolvedValue(rooms as never);
    renderBookingPage();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Backend chưa phản hồi",
    );
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("button", { name: /PCD1/ })).toBeTruthy();
  });
});
describe("Figma booking layout interactions", () => {
  it("selects rooms without a search bar and keeps the reservation selection in sync", async () => {
    renderBookingPage();
    await screen.findByRole("button", { name: /PCD1/ });
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /PCD2/ }));
    expect(
      screen.getByRole("button", { name: /PCD2/ }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      (screen.getByRole("combobox", { name: "Đổi phòng" }) as HTMLSelectElement)
        .value,
    ).toBe("4");
  });
  it("shows both rooms without capacity or equipment filters and keeps date selection", async () => {
    renderBookingPage();
    await screen.findByRole("button", { name: /PCD1/ });
    expect(screen.getByRole("button", { name: /PCD2/ })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Sức chứa phòng" })).toBeNull();
    expect(screen.queryByText("Thiết bị cần thiết:")).toBeNull();
    expect(screen.queryByText("Thông tin thiết bị đang cập nhật")).toBeNull();
    expect(document.getElementById("booking-date")).toBeTruthy();
  });
  it("books directly from a slot in the second room card", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    fireEvent.click(
      screen.getAllByRole("button", {
        name: /Phòng chuyên đề 2.*còn trống/,
      })[0],
    );
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Đặt phòng thành công");
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: 4 }),
    );
  });
  it("does not reuse the first room's availability for the second room", async () => {
    vi.mocked(getBookingAvailability).mockImplementation(
      async (roomId, date) =>
        ({
          ...availabilityFor(date),
          room_id: roomId,
          slots: roomId === 4 ? [] : availabilityFor(date).slots,
        }) as never,
    );
    renderBookingPage();
    await chooseAvailableSlot();
    const unavailable = screen.getAllByRole("button", {
      name: /Phòng chuyên đề 2.*không khả dụng/,
    });
    expect(unavailable).toHaveLength(6);
    expect(
      unavailable.every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);
  });
  it("preserves fixed shift start options in the reservation dropdown", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    const select = screen.getByRole("combobox", { name: "Khung giờ chọn" });
    fireEvent.change(select, { target: { value: "09:30" } });
    expect((select as HTMLSelectElement).value).toBe("09:30");
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Đặt phòng thành công");
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: 3 }),
    );
  });
  it("displays every available start time on the room card", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    const available = screen.getAllByRole("button", {
      name: /Phòng chuyên đề 1.*còn trống/,
    });
    const select = screen.getByRole("combobox", {
      name: "Khung giờ chọn",
    }) as HTMLSelectElement;
    expect(available).toHaveLength(6);
    expect(available).toHaveLength(select.options.length - 1);
    expect(screen.getByRole("button", {
      name: "Phòng chuyên đề 1 07:30 đến 09:30 còn trống",
    })).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "Phòng chuyên đề 1 17:30 đến 19:30 còn trống",
    })).toBeTruthy();
    expect(screen.queryByRole("button", {
      name: /Phòng chuyên đề 1 18:30 đến 20:30/,
    })).toBeNull();
    expect(screen.getByRole("option", { name: "Chọn phòng" })).toBeTruthy();
  });
  it("limits shifts to 17:30–19:30 with fixed duration", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    expect(screen.queryByRole("combobox", { name: "Thời lượng" })).toBeNull();
    const select = screen.getByRole("combobox", {name:"Khung giờ chọn"}) as HTMLSelectElement;
    expect(select.options[select.options.length - 1].value).toBe("17:30");
    expect(document.querySelectorAll(".fp-room-code.blue")).toHaveLength(0);
  });
});

describe("Student ID numeric input", () => {
  it("removes letters and special characters", async () => {
    renderBookingPage();
    await screen.findByRole("button", { name: /PCD1/ });
    const input = screen.getByRole("textbox", {
      name: "MSSV người đặt",
    }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "ab2215-1050@0089" } });
    expect(input.value).toBe("221510500089");
  });

  it.each([
    ["12345", "12345", false],
    ["001234567890", "001234567890", true],
    ["123456789012345", "123456789012", true],
  ])(
    "validates the 12-digit format for %s",
    async (value, expected, isValid) => {
      renderBookingPage();
      await screen.findByRole("button", { name: /PCD1/ });
      const input = screen.getByRole("textbox", {
        name: "MSSV người đặt",
      }) as HTMLInputElement;
      fireEvent.change(input, { target: { value } });
      expect(input.value).toBe(expected);
      expect(input.checkValidity()).toBe(isValid);
    },
  );
});

describe("Required student ID", () => {
  it("blocks booking when student ID is empty", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    const input = screen.getByRole("textbox", {
      name: "MSSV người đặt",
    }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    expect(input.required).toBe(true);
    expect(input.checkValidity()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đặt phòng/ }));
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("rejects an 11-digit student ID", async () => {
    renderBookingPage();
    await chooseAvailableSlot();
    const input = screen.getByRole("textbox", {
      name: "MSSV người đặt",
    }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12345678901" } });
    expect(input.checkValidity()).toBe(false);
    expect(input.validity.patternMismatch).toBe(true);
    expect(createBooking).not.toHaveBeenCalled();
  });
});
