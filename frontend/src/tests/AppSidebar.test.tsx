import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { useAuth } from "../auth/AuthContext.jsx";
import AppSidebar from "../components/AppSidebar";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));

describe("shared sidebar", () => {
  it.each([
    ["/dashboard", "Tổng quan"],
    ["/download", "Tải ứng dụng"],
    ["/booking", "Đặt phòng học"],
    ["/my-bookings", "Lịch đặt"],
    ["/profile", "Cài đặt tài khoản"],
  ])("highlights the current section at %s", (path, label) => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: {
        id: 1,
        email: "student@ut.edu.vn",
        display_name: "Student",
        role: "student",
      },
    });
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppSidebar />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: label }).getAttribute("aria-current"),
    ).toBe("page");
    expect(screen.queryByRole("link", { name: "Hồ sơ cá nhân" })).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Check-in & vé điện tử" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Hỗ trợ & Hướng dẫn" }),
    ).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Cài đặt tài khoản" })
        .getAttribute("href"),
    ).toBe("/profile#account-settings");
  });

  it.each(["librarian", "admin"])("shows the staff menu for %s", (role) => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: {
        id: 2,
        email: "staff@ut.edu.vn",
        display_name: "Staff",
        role,
      },
    });
    render(
      <MemoryRouter>
        <AppSidebar />
      </MemoryRouter>,
    );
    expect(
      screen
        .getByRole("link", { name: "Check-in thủ công" })
        .getAttribute("href"),
    ).toBe("/librarian/checkin");
    expect(
      screen
        .getByRole("link", { name: "Thống kê & báo cáo" })
        .getAttribute("href"),
    ).toBe("/librarian/reports");
    expect(screen.queryByRole("link", { name: "Phòng & sức chứa" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Đặt phòng học" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Lịch đặt" })).toBeNull();
  });

  it("toggles the menu and closes it after choosing a link", () => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: {
        id: 1,
        email: "student@ut.edu.vn",
        display_name: "Student",
        role: "student",
      },
    });
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AppSidebar />
      </MemoryRouter>,
    );

    const menuButton = screen.getByRole("button", { name: "Mở menu" });
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(menuButton);
    expect(
      screen
        .getByRole("button", { name: "Đóng menu" })
        .getAttribute("aria-expanded"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("link", { name: "Đặt phòng học" }));
    expect(
      screen
        .getByRole("button", { name: "Mở menu" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("signs out and opens login", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: {
        id: 1,
        email: "student@ut.edu.vn",
        display_name: "Student",
        role: "student",
      },
      signOut,
    });
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route path="/dashboard" element={<AppSidebar />} />
          <Route path="/login" element={<h1>Đăng nhập</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
    expect(
      await screen.findByRole("heading", { name: "Đăng nhập" }),
    ).toBeTruthy();
    expect(signOut).toHaveBeenCalledOnce();
  });
});
