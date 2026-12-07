import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import AppTopbar from "../components/AppTopbar";
import { useAuth } from "../auth/AuthContext.jsx";
import DashboardPage from "../pages/DashboardPage.jsx";
import BookingPage from "../pages/BookingPage";
import MyBookingsPage from "../pages/MyBookingsPage";
import ProfilePage from "../pages/ProfilePage.jsx";
import LoginPage from "../pages/LoginPage";
import LibrarianLayout from "../components/LibrarianLayout.jsx";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));

function renderToolbar(props = {}) {
  vi.mocked(useAuth, { partial: true }).mockReturnValue({
    user: { id: 1, display_name: "Nguyễn Văn An", email: "an@ut.edu.vn" },
    signOut: vi.fn().mockResolvedValue(undefined),
  });
  return render(
    <MemoryRouter>
      <AppTopbar {...props} />
    </MemoryRouter>,
  );
}

describe("shared application toolbar", () => {
  it("renders the same shared staff layout for admins and librarians", () => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: { id: 3, display_name: "Staff", email: "staff@ut.edu.vn", role: "admin" },
      signOut: vi.fn(),
    });
    const admin = renderToStaticMarkup(<StaticRouter location="/admin/rooms"><LibrarianLayout /></StaticRouter>);
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: { id: 3, display_name: "Staff", email: "staff@ut.edu.vn", role: "librarian" },
      signOut: vi.fn(),
    });
    const librarian = renderToStaticMarkup(<StaticRouter location="/admin/rooms"><LibrarianLayout /></StaticRouter>);
    const student = renderToStaticMarkup(<StaticRouter location="/admin/rooms"><AppTopbar /></StaticRouter>);
    expect(admin).toBe(librarian);
    expect(admin.match(/<header class="uth-topbar"[\s\S]*?<\/header>/)?.[0]).toBe(student);
    expect(admin).toContain("Phòng &amp; sức chứa");
    expect(admin).not.toContain("Đặt phòng học");
    expect(admin).not.toContain("display-preferences-theme");
  });

  it("renders identical toolbars on all four main pages without a profile sidebar item", () => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({
      user: { id: 1, display_name: "Nguyễn Văn An", email: "an@ut.edu.vn" },
      signOut: vi.fn(),
    });
    const markup = [
      DashboardPage,
      BookingPage,
      MyBookingsPage,
      ProfilePage,
    ].map((Page) =>
      renderToStaticMarkup(
        <StaticRouter location="/profile">
          <Page />
        </StaticRouter>,
      ),
    );
    const headers = markup.map(
      (html) => html.match(/<header class="uth-topbar"[\s\S]*?<\/header>/)?.[0],
    );
    expect(headers[0]).toBeTruthy();
    headers.forEach((header) => expect(header).toBe(headers[0]));
    headers.forEach((header) => expect(header).not.toContain("display-preferences-theme"));
    markup.slice(0, 3).forEach((html) => expect(html).not.toContain("display-preferences-theme"));
    expect(markup[3].match(/class="display-preferences-theme"/g)).toHaveLength(1);
    const sidebars = markup.map(
      (html) => html.match(/<aside class="uth-sidebar"[\s\S]*?<\/aside>/)?.[0],
    );
    expect(sidebars[0]).toBeTruthy();
    sidebars.forEach((sidebar) => expect(sidebar).toBe(sidebars[0]));
    expect(markup[3].match(/<aside[\s\S]*?<\/aside>/)?.[0]).not.toContain(
      "Hồ sơ cá nhân",
    );
  });

  it("does not show an appearance switch on the login page", () => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({ user: null });
    const markup = renderToStaticMarkup(
      <StaticRouter location="/login"><LoginPage /></StaticRouter>,
    );
    expect(markup).toContain("Đăng nhập UTH-SeatSense");
    expect(markup).not.toContain("display-preferences-theme");
  });

  it("shows the same utilities and profile link", () => {
    renderToolbar();
    expect(screen.queryByRole("button", { name: "Đăng xuất" })).toBeNull();
    expect(
      screen.getByRole("link", { name: /Sơ đồ trường/ }).getAttribute("href"),
    ).toBe("/dashboard#dash-areas");
    expect(
      screen
        .getByRole("link", { name: /Cổng Portal UTH/ })
        .getAttribute("href"),
    ).toBe("https://portal.ut.edu.vn");
    expect(
      screen.getByRole("link", { name: /Mở hồ sơ/ }).getAttribute("href"),
    ).toBe("/profile");
  });

  it("does not render a search bar", () => {
    renderToolbar();
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("opens reminders and closes them with Escape", () => {
    renderToolbar();
    const button = screen.getByRole("button", { name: "Thông báo thư viện" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("link", { name: /Mở trang check-in/ }),
    ).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

});
