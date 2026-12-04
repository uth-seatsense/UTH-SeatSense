import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "../App.jsx";

function renderRoute(location) {
  return renderToStaticMarkup(
    createElement(StaticRouter, { location }, createElement(App)),
  );
}

describe("application routes", () => {
  it("renders the OTP login page rather than a placeholder", () => {
    const markup = renderRoute("/login");
    expect(markup).toContain('class="lp-root"');
    expect(markup).toContain('type="email"');
    expect(markup).toContain('class="lp-title"');
    expect(markup).not.toContain("skeleton-page");
  });

  it.each(["/booking", "/my-bookings", "/checkin", "/librarian/checkin", "/librarian/bookings", "/librarian/audit-logs", "/librarian/reports", "/admin/rooms", "/profile", "/rooms/1"])(
    "protects authenticated route when signed out: %s",
    (location) => {
      const markup = renderRoute(location);
      expect(markup).toContain('class="feature-panel feature-form"');
      expect(markup).toContain('href="/login"');
    },
  );

  it("renders dashboard and links to booking", () => {
    const markup = renderRoute("/dashboard");
    expect(markup).toContain('class="dashboard-v2 uth-app-shell"');
    expect(markup).toMatch(/<a[^>]*href="\/booking"/);
  });

  it("renders the booking route without the global navigation", () => {
    const markup = renderRoute("/booking");
    expect(markup).not.toContain('class="app-navigation"');
    expect(markup).toContain('class="feature-panel feature-form"');
  });

  it("shows global navigation outside dashboard and booking pages", () => {
    expect(renderRoute("/login")).toContain('class="app-navigation"');
    expect(renderRoute("/health")).toContain('class="app-navigation"');
    expect(renderRoute("/booking")).not.toContain('class="app-navigation"');
  });

  it("does not render the legacy Home header on the dashboard", () => {
    const markup = renderRoute("/dashboard");
    expect(markup).not.toContain('class="site-header"');
    expect(markup.match(/class="dashboard-v2 uth-app-shell"/g)).toHaveLength(1);
    expect(markup.match(/<main/g)).toHaveLength(1);
  });

  it("marks Login as the current navigation link", () => {
    expect(renderRoute("/login")).toMatch(
      /<a(?=[^>]*class="app-navigation-login(?: active)?")(?=[^>]*aria-current="page")[^>]*>/,
    );
  });

  it("keeps Health available without adding it to global navigation", () => {
    expect(renderRoute("/login")).not.toContain('href="/health"');
    expect(renderRoute("/health")).toContain("Health Check");
  });

  it("keeps the original login navigation without the shared toolbar", () => {
    const markup = renderRoute("/login");
    expect(markup).not.toContain('class="uth-topbar"');
    expect(markup).toContain('class="app-navigation-login active"');
    expect(markup.indexOf('class="app-navigation-links"')).toBeLessThan(
      markup.indexOf('app-navigation-login'),
    );
    expect(renderRoute("/health")).toContain('class="uth-topbar"');
  });

  it("renders the 404 page for unknown routes", () => {
    expect(renderRoute("/missing")).toContain("<h1>404</h1>");
  });
});
