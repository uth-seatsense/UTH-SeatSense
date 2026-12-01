import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import AppTopbar from "../components/AppTopbar";
import { useAuth } from "../auth/AuthContext.jsx";
import DashboardPage from "../pages/DashboardPage.jsx";
import BookingPage from "../pages/BookingPage";
import MyBookingsPage from "../pages/MyBookingsPage";
import ProfilePage from "../pages/ProfilePage.jsx";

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
    const sidebars = markup.map(
      (html) => html.match(/<aside class="uth-sidebar"[\s\S]*?<\/aside>/)?.[0],
    );
    expect(sidebars[0]).toBeTruthy();
    sidebars.forEach((sidebar) => expect(sidebar).toBe(sidebars[0]));
    expect(markup[3].match(/<aside[\s\S]*?<\/aside>/)?.[0]).not.toContain(
      "Hồ sơ cá nhân",
    );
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

  it("preserves local search filtering", () => {
    const onSearchChange = vi.fn();
    renderToolbar({ searchValue: "", onSearchChange });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "B301" },
    });
    expect(onSearchChange).toHaveBeenCalledWith("B301");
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

  it("sends global search to booking with its query", () => {
    vi.mocked(useAuth, { partial: true }).mockReturnValue({ user: null });
    render(
      <MemoryRouter initialEntries={["/profile"]}>
        <Routes>
          <Route path="/profile" element={<AppTopbar />} />
          <Route path="/booking" element={<h1>Đặt phòng</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "B301" },
    });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByRole("heading").textContent).toBe("Đặt phòng");
  });
});
