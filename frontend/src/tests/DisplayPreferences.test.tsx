import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DisplayPreferences from "../components/DisplayPreferences";
import { PreferencesSync, setTheme } from "../preferences/preferences";

const key = "uth-seatsense.theme";

function mount() {
  return render(
    <>
      <PreferencesSync />
      <DisplayPreferences />
    </>,
  );
}

beforeEach(() => {
  localStorage.clear();
  act(() => setTheme("light"));
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => setTheme("light"));
  localStorage.clear();
});

describe("light and dark appearance", () => {
  it("toggles the document theme and persists the choice without changing language", () => {
    document.documentElement.lang = "vi";
    mount();
    const button = screen.getByRole("button", { name: "Chế độ tối" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(localStorage.getItem(key)).toBe("dark");
    expect(document.documentElement.lang).toBe("vi");
    fireEvent.click(button);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(key)).toBe("light");
  });

  it("restores the saved theme when the application mounts again", () => {
    localStorage.setItem(key, "dark");
    const first = mount();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("button").getAttribute("aria-pressed")).toBe(
      "true",
    );
    first.unmount();
    mount();
    expect(screen.getByRole("button").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("keeps mounted appearance settings synchronized", () => {
    render(
      <>
        <PreferencesSync />
        <DisplayPreferences />
        <DisplayPreferences expanded />
      </>,
    );
    const buttons = screen.getAllByRole("button", { name: "Chế độ tối" });
    fireEvent.click(buttons[1]);
    buttons.forEach((button) =>
      expect(button.getAttribute("aria-pressed")).toBe("true"),
    );
    expect(
      screen.getByText("Lựa chọn được lưu trên trình duyệt này."),
    ).toBeTruthy();
  });

  it("synchronizes changes and reset events from other browser tabs", () => {
    mount();
    localStorage.setItem(key, "dark");
    act(() =>
      window.dispatchEvent(
        new StorageEvent("storage", { key, newValue: "dark" }),
      ),
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
    localStorage.clear();
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: null })));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("falls back to light for an invalid saved theme", () => {
    localStorage.setItem(key, "invalid-theme");
    mount();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("still works when browser storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("Blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Blocked");
    });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Chế độ tối" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("can render the account setting statically", () => {
    expect(renderToStaticMarkup(<DisplayPreferences />)).toContain(
      'aria-pressed="false"',
    );
  });

  it("updates the browser chrome color with the selected theme", () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    try {
      mount();
      fireEvent.click(screen.getByRole("button", { name: "Chế độ tối" }));
      expect(meta.content).toBe("#122622");
      fireEvent.click(screen.getByRole("button", { name: "Chế độ tối" }));
      expect(meta.content).toBe("#006b5d");
    } finally {
      meta.remove();
    }
  });
});
