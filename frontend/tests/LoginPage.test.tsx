import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
import LoginPage from "../src/pages/LoginPage.tsx";

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  requestLoginOtp: vi.fn(),
}));

vi.mock("../src/auth/AuthContext.jsx", () => ({
  useAuth: () => ({ user: null, login: mocks.login }),
}));

vi.mock("../src/services/authApi.ts", () => ({
  requestLoginOtp: mocks.requestLoginOtp,
}));

const testEmail = "21510509213@ut.edu.vn";

function CurrentPath() {
  const location = useLocation();
  return <span data-testid="current-path">{location.pathname}</span>;
}

function renderLogin(initialEntries = ["/login"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <LoginPage />
      <CurrentPath />
    </MemoryRouter>,
  );
}

function getFormFor(label: RegExp) {
  const input = screen.getByLabelText(label);
  const form = input.closest("form");
  if (!form) throw new Error("Expected the field to be inside a form");
  return form;
}

async function requestCode(expiresInSeconds = 300) {
  mocks.requestLoginOtp.mockResolvedValueOnce({
    status: "otp_sent",
    expiresInSeconds,
    resendCooldownSeconds: 60,
    mockInbox: { to: testEmail, otp: "482910" },
  });
  fireEvent.change(screen.getByLabelText(/Email/), {
    target: { value: testEmail },
  });
  await act(async () => {
    fireEvent.submit(getFormFor(/Email/));
  });
}

beforeEach(() => {
  mocks.login.mockReset();
  mocks.requestLoginOtp.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LoginPage OTP flow", () => {
  it("presents a shared library login without letting users choose their role", () => {
    renderLogin();
    expect(screen.getByRole("heading", { name: "Đăng nhập UTH-SeatSense" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Đăng nhập UTH-SeatSense" })).toBeTruthy();
    expect(screen.getByText("CỔNG THƯ VIỆN UTH")).toBeTruthy();
    expect(screen.getByText("Dành cho sinh viên và thủ thư.")).toBeTruthy();
    expect(screen.getByText(/Hệ thống tự xác định quyền/)).toBeTruthy();
    expect(screen.queryByText("Đăng nhập sinh viên")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByLabelText(/Email/).getAttribute("placeholder")).toBe("ten@ut.edu.vn");
    expect(
      screen.getByRole("button", { name: /UTH Single Sign-On/ }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows the mock inbox code and signs in with a valid OTP", async () => {
    mocks.login.mockResolvedValue({ role: "student" });
    renderLogin();
    await requestCode();

    expect(screen.getByRole("status").textContent).toContain("482910");
    fireEvent.change(screen.getByLabelText(/OTP/), {
      target: { value: "482910" },
    });
    await act(async () => {
      fireEvent.submit(getFormFor(/OTP/));
    });

    expect(mocks.login).toHaveBeenCalledWith(testEmail, "482910");
    expect(screen.getByTestId("current-path").textContent).toBe("/booking");
  });

  it("routes a librarian account to the shared staff landing page", async () => {
    mocks.login.mockResolvedValue({ role: "librarian" });
    renderLogin();
    await requestCode();
    fireEvent.change(screen.getByLabelText(/OTP/), {
      target: { value: "482910" },
    });

    await act(async () => {
      fireEvent.submit(getFormFor(/OTP/));
    });

    expect(screen.getByTestId("current-path").textContent).toBe("/librarian/bookings");
  });

  it("preserves the protected page requested before login", async () => {
    mocks.login.mockResolvedValue({ role: "librarian" });
    renderLogin([{ pathname: "/login", state: { from: { pathname: "/checkin" } } }]);
    await requestCode();
    fireEvent.change(screen.getByLabelText(/OTP/), {
      target: { value: "482910" },
    });

    await act(async () => {
      fireEvent.submit(getFormFor(/OTP/));
    });

    expect(screen.getByTestId("current-path").textContent).toBe("/checkin");
  });

  it("shows a wrong-code message for an invalid OTP", async () => {
    mocks.login.mockRejectedValue(Object.assign(new Error("invalid"), { code: "invalid_otp" }));
    renderLogin();
    await requestCode();
    fireEvent.change(screen.getByLabelText(/OTP/), {
      target: { value: "111111" },
    });
    await act(async () => {
      fireEvent.submit(getFormFor(/OTP/));
    });

    expect(screen.getByRole("alert").textContent).toContain("Mã OTP không đúng");
  });

  it("shows an expired-code message when the OTP has expired", async () => {
    renderLogin();
    await requestCode(0);
    fireEvent.change(screen.getByLabelText(/OTP/), {
      target: { value: "482910" },
    });
    await act(async () => {
      fireEvent.submit(getFormFor(/OTP/));
    });

    expect(screen.getByRole("alert").textContent).toContain("Mã OTP đã hết hạn");
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it("shows a wrong-code message when the local countdown is still active", async () => {
    mocks.login.mockRejectedValue(
      Object.assign(new Error("expired"), { code: "otp_expired" }),
    );
    renderLogin();
    await requestCode();
    fireEvent.change(screen.getByLabelText(/OTP/), {
      target: { value: "365784" },
    });
    await act(async () => {
      fireEvent.submit(getFormFor(/OTP/));
    });

    const message = screen.getByRole("alert").textContent ?? "";
    expect(message).toContain("Mã OTP không đúng");
    expect(message).not.toContain("Mã OTP đã hết hạn");
  });

  it("starts a 60-second cooldown and requests another code after it ends", async () => {
    vi.useFakeTimers();
    const { container } = renderLogin();
    await requestCode();
    const resendButton = container.querySelector(".lp-resend-btn") as HTMLButtonElement;
    expect(resendButton.textContent).toContain("60s");
    expect(resendButton.disabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(resendButton.disabled).toBe(false);

    mocks.requestLoginOtp.mockResolvedValueOnce({
      status: "otp_sent",
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
      mockInbox: { to: testEmail, otp: "482910" },
    });
    await act(async () => {
      fireEvent.click(resendButton);
      await Promise.resolve();
    });

    expect(mocks.requestLoginOtp).toHaveBeenCalledTimes(2);
    expect(resendButton.disabled).toBe(true);
  });
});

it("keeps the OTP entry available after a lost delivery response without resending", async () => {
  mocks.requestLoginOtp.mockRejectedValueOnce({status:502});
  renderLogin();
  fireEvent.change(screen.getByLabelText(/Email/), {target:{value:testEmail}});
  await act(async () => {
    const form = getFormFor(/Email/);
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(mocks.requestLoginOtp).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText(/OTP/)).toBeTruthy();
  expect(screen.getByText(/Kiểm tra email trước/)).toBeTruthy();
});
