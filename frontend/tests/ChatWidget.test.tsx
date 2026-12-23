import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
import ChatWidget from "../src/components/ChatWidget";
import { sendChatMessage } from "../src/services/api.js";

vi.mock("../src/services/api.js", () => ({ sendChatMessage: vi.fn() }));

function Location() {
  const location = useLocation();
  return (
    <output aria-label="Đường dẫn">
      {location.pathname}
      {location.search}
    </output>
  );
}
function mount(role = "student") {
  return render(
    <MemoryRouter>
      <ChatWidget role={role} />
      <Location />
    </MemoryRouter>,
  );
}
function open() {
  fireEvent.click(screen.getByRole("button", { name: "Mở Cú thủ thư" }));
}
function ask(text: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Câu hỏi của bạn" }), {
    target: { value: text },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
}

beforeEach(() => {
  vi.mocked(sendChatMessage).mockReset();
  vi.mocked(sendChatMessage).mockResolvedValue({
    answer: "Thông tin thư viện",
    suggested_actions: [],
  });
});
afterEach(() => vi.useRealTimers());

describe("ChatWidget", () => {
  function draggableLauncher() {
    vi.stubGlobal(
      "PointerEvent",
      class extends MouseEvent {
        pointerId: number;
        pointerType: string;
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init);
          this.pointerId = init.pointerId ?? 1;
          this.pointerType = init.pointerType ?? "mouse";
        }
      },
    );
    const button = screen.getByRole("button", { name: "Mở Cú thủ thư" });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      width: 256,
      height: 270,
      left: 744,
      right: 1000,
      top: 474,
      bottom: 744,
      x: 744,
      y: 474,
      toJSON: () => ({}),
    });
    return button;
  }

  it("moves the character without opening chat after a drag", () => {
    const { container } = mount();
    const button = draggableLauncher();
    fireEvent.pointerDown(button, {
      pointerId: 1,
      button: 0,
      clientX: 900,
      clientY: 600,
    });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 700, clientY: 500 });
    fireEvent.pointerUp(button, { pointerId: 1 });
    fireEvent.click(button, { detail: 1 });
    const widget = container.querySelector(".chat-widget") as HTMLElement;
    expect(widget.style.getPropertyValue("--chat-right")).toBe("224px");
    expect(widget.style.getPropertyValue("--chat-bottom")).toBe("124px");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.pointerDown(button, {
      pointerId: 2,
      button: 0,
      clientX: 700,
      clientY: 500,
    });
    fireEvent.pointerUp(button, { pointerId: 2 });
    fireEvent.click(button, { detail: 1 });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(widget.style.getPropertyValue("--chat-drawer-right")).toBe("224px");
    fireEvent.pointerDown(button, {
      pointerId: 3,
      button: 0,
      clientX: 700,
      clientY: 500,
    });
    fireEvent.pointerMove(button, { pointerId: 3, clientX: 650, clientY: 500 });
    fireEvent.pointerUp(button, { pointerId: 3 });
    fireEvent.click(button, { detail: 1 });
    expect(widget.style.getPropertyValue("--chat-drawer-right")).toBe("274px");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps the character inside the viewport and supports keyboard movement", () => {
    const { container } = mount();
    const button = draggableLauncher();
    fireEvent.pointerDown(button, {
      pointerId: 1,
      button: 0,
      clientX: 900,
      clientY: 600,
    });
    fireEvent.pointerMove(button, {
      pointerId: 1,
      clientX: 9000,
      clientY: 9000,
    });
    fireEvent.pointerUp(button, { pointerId: 1 });
    const widget = container.querySelector(".chat-widget") as HTMLElement;
    expect(widget.style.getPropertyValue("--chat-right")).toBe("12px");
    expect(widget.style.getPropertyValue("--chat-bottom")).toBe("12px");
    fireEvent.keyDown(button, { key: "ArrowLeft", altKey: true });
    expect(widget.style.getPropertyValue("--chat-right")).toBe("32px");
    fireEvent.keyDown(button, { key: "ArrowUp", altKey: true });
    expect(widget.style.getPropertyValue("--chat-bottom")).toBe("32px");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still opens chat when pointer movement stays below the drag threshold", () => {
    mount();
    const button = draggableLauncher();
    fireEvent.pointerDown(button, {
      pointerId: 1,
      button: 0,
      clientX: 900,
      clientY: 600,
    });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 901, clientY: 601 });
    fireEvent.pointerUp(button, { pointerId: 1 });
    fireEvent.click(button, { detail: 1 });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("opens, focuses the input, closes with Escape and restores focus", () => {
    mount();
    expect(screen.getByText("Bạn cần giúp đỡ gì không?")).toBeTruthy();
    expect(screen.getByText("Cú thủ thư")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    expect(screen.queryByText("Bạn cần giúp đỡ gì không?")).toBeNull();
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Mở Cú thủ thư" }),
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Đóng khung chat" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends trimmed messages and plain-text answers with navigation actions", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      answer: "Còn phòng <script>alert(1)</script>",
      suggested_actions: [
        { type: "view_availability", room_id: 4, url: "https://untrusted.invalid" },
        { type: "view_availability", room_id: -1 },
        { type: "view_room", room_id: 4, label: "Xem phòng" },
        { type: "book_room", room_id: 4, label: "Đặt phòng ngay" },
      ],
    });
    const { container } = mount();
    open();
    ask("  Tìm phòng CS1  ");
    await screen.findByText("Còn phòng <script>alert(1)</script>");
    expect(container.querySelector("script")).toBeNull();
    expect(sendChatMessage).toHaveBeenCalledWith("Tìm phòng CS1", [], {
      signal: expect.any(AbortSignal),
    });
    const link = screen.getByRole("link", { name: "Xem lịch đặt" });
    expect(screen.getAllByRole("link")).toEqual([link]);
    expect(link.getAttribute("href")).toBe("/booking?roomId=4");
    fireEvent.click(link);
    expect(screen.getByLabelText("Đường dẫn").textContent).toBe(
      "/booking?roomId=4",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the requested calendar date in a safe booking link", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      answer: "PCD1 có lịch trống ngày mai.",
      suggested_actions: [
        { type: "view_availability", room_id: 4, date: "2030-01-02", url: "https://untrusted.invalid" },
      ],
    });
    mount();
    open();
    ask("Ngày mai PCD1 trống giờ nào?");
    await screen.findByText("PCD1 có lịch trống ngày mai.");
    const link = screen.getByRole("link", { name: "Xem lịch đặt" });
    expect(link.getAttribute("href")).toBe("/booking?roomId=4&date=2030-01-02");
  });

  it.each([
    ["student", "Ngày mai PCD1 trống giờ nào?", "Phòng nào đang mất tín hiệu?"],
    ["librarian", "Phòng nào đang mất tín hiệu?", "Lịch đặt của tôi"],
    ["admin", "Phòng nào đang mất tín hiệu?", "Lịch đặt của tôi"],
  ])(
    "shows and sends role-specific prompts for %s",
    async (role, prompt, absent) => {
      mount(role);
      open();
      expect(screen.queryByRole("button", { name: absent })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: prompt }));
      await screen.findByText("Thông tin thư viện");
      expect(screen.queryByRole("button", { name: prompt })).toBeNull();
      expect(sendChatMessage).toHaveBeenCalledWith(
        prompt,
        [],
        expect.any(Object),
      );
    },
  );

  it("hides a suggested question after the user asks it with different punctuation", async () => {
    mount();
    open();
    ask("Quy định check-in QR?");
    await screen.findByText("Thông tin thư viện");
    expect(
      screen.queryByRole("button", { name: "Quy định check-in QR" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Ngày mai PCD1 trống giờ nào?",
      }),
    ).toBeTruthy();
  });

  it("prevents empty input and duplicate requests while loading", async () => {
    let resolve!: (value: unknown) => void;
    vi.mocked(sendChatMessage).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    mount();
    open();
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sendChatMessage).not.toHaveBeenCalled();
    ask("Tìm phòng");
    expect(screen.getByText("Trợ lý đang trả lời…")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(
      screen.getByRole("button", { name: "Quy định check-in QR" }),
    );
    expect(sendChatMessage).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ answer: "Đã tìm", suggested_actions: [] }));
  });

  it("shows Vietnamese 429 feedback, preserves the question and enforces cooldown", async () => {
    vi.useFakeTimers();
    vi.mocked(sendChatMessage).mockRejectedValue({ status: 429 });
    mount();
    open();
    await act(async () => ask("Tìm phòng"));
    expect(screen.getByRole("alert").textContent).toContain(
      "Bạn gửi quá nhiều câu hỏi",
    );
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Tìm phòng",
    );
    expect(
      (screen.getByRole("button", { name: "Gửi" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(
      (screen.getByRole("button", { name: "Gửi" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("shows Vietnamese 504 timeout feedback and preserves the question for retry", async () => {
    vi.mocked(sendChatMessage).mockRejectedValueOnce({
      status: 504,
      code: "chat_timeout",
    });
    mount();
    open();
    ask("Chỗ tự học CS1 còn bao nhiêu chỗ?");
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toContain(
      "quá thời gian cho phép",
    );
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Chỗ tự học CS1 còn bao nhiêu chỗ?",
    );
  });

  it("handles network failures and retries without including the failed turn twice", async () => {
    vi.mocked(sendChatMessage).mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );
    mount();
    open();
    ask("Xin chào");
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toContain("kiểm tra mạng");
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await screen.findByText("Thông tin thư viện");
    expect(sendChatMessage).toHaveBeenLastCalledWith(
      "Xin chào",
      [],
      expect.any(Object),
    );
  });

  it("sends previous successful turns as history", async () => {
    vi.useFakeTimers();
    mount();
    open();
    await act(async () => ask("Câu đầu"));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await act(async () => ask("Câu sau"));
    expect(sendChatMessage).toHaveBeenLastCalledWith(
      "Câu sau",
      [
        { role: "user", content: "Câu đầu" },
        expect.objectContaining({
          role: "assistant",
          content: "Thông tin thư viện",
        }),
      ],
      expect.any(Object),
    );
  });

  it("aborts in-flight requests on unmount", async () => {
    vi.mocked(sendChatMessage).mockImplementation(() => new Promise(() => {}));
    const { unmount } = mount();
    open();
    ask("Tìm phòng");
    const signal = vi.mocked(sendChatMessage).mock.calls[0][2].signal;
    unmount();
    expect(signal.aborted).toBe(true);
  });
});

it.each(["admin", "librarian"])("hides document management for %s", role => {
  const {container} = mount(role);
  open();
  expect(screen.queryByText("Tài liệu")).toBeNull();
  expect(container.querySelector('input[type="file"]')).toBeNull();
});
