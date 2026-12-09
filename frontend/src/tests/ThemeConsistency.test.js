import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import theme from "../theme/theme";

const css = (name) =>
  readFileSync(`${process.cwd()}/src/styles/${name}.css`, "utf8");
const main = css("main");
const dark = css("dark-theme");
const booking = css("booking-figma");
const bookings = css("my-bookings");
const sidebar = css("app-sidebar");
const librarian = css("librarian");

describe("shared visual theme", () => {
  it("shares content gutters across sidebar pages without affecting dialogs", () => {
    expect(sidebar).toContain("--page-gutter: 24px");
    expect(sidebar).toContain("--page-gutter: 16px");
    expect(sidebar).toContain(".uth-app-shell > .uth-app-workspace > main");
    expect(sidebar).toContain("padding: var(--page-top-space) var(--page-gutter) 40px");
    expect(sidebar).toContain("padding-inline: var(--page-gutter)");
    expect(sidebar).toContain("max-width: none");
  });

  it("uses one font across page shells without changing the icon font", () => {
    for (const css of [booking, bookings, sidebar, librarian]) {
      expect(css).toContain("font-family: var(--font-sans)");
      expect(css).not.toMatch(/font-family:\s*Inter/);
    }
    expect(main).toContain('font-family: "Material Symbols Outlined"');
    expect(theme.typography.fontFamily).toBe("var(--font-sans)");
  });

  it("keeps component colors connected to the active CSS theme", () => {
    expect(theme.colors.primary).toBe("var(--primary)");
    expect(theme.colors.surface).toBe("var(--surface)");
    expect(theme.colors.muted).toBe("var(--muted)");
    for (const token of ["--text:", "--text-muted:", "--surface:"]) {
      expect(main).toContain(token);
      expect(dark).toContain(token);
    }
  });

  it("pairs warm yellow guidance with teal accents without overriding status colors", () => {
    const panels = css("information-panels");
    for (const token of ["--info-bg:", "--info-border:", "--info-text:", "--info-heading:", "--info-icon:"]) {
      expect(main).toContain(token);
      expect(dark).toContain(token);
    }
    for (const selector of [".fp-policy", ".librarian-checkin-guide", ".mb-policy-grid article", ".dash-notice", ".reports-data-note"]) {
      expect(panels).toContain(selector);
    }
    expect(panels).toContain("background: var(--info-bg)");
    expect(panels).toContain("border-inline-start: 3px solid var(--info-accent)");
    expect(panels).toContain("background: var(--info-icon-bg)");
    expect(panels).not.toContain(".feedback--error");
    expect(panels).not.toContain(".feedback--success");
    expect(panels).not.toContain(".stale-warning--disconnected");
  });

  it("separates guidance headings from body text and numbers check-in steps", () => {
    const panels = css("information-panels");
    expect(panels).toContain("color: var(--info-heading)");
    expect(panels).toContain("content: counter(checkin-step)");
    expect(main).toContain("--info-text: #5e5138");
    expect(main).toContain("--info-bg: #fff9e9");
    expect(main).toContain("--info-icon: #087f70");
    expect(dark).toContain("--info-bg: #332c1c");
  });
});
