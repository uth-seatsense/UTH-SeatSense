import { useEffect, useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

const STORAGE_KEY = "uth-seatsense.theme";
const listeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    // Private browsing or invalid storage must not prevent opening the app.
    return "light";
  }
}

let theme = readTheme();

function applyTheme() {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#122622" : "#006b5d");
}

function update(next: Theme, persist = true) {
  theme = next;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The current session still works when local storage is unavailable.
    }
  }
  applyTheme();
  listeners.forEach((listener) => listener());
}

export function setTheme(next: Theme) {
  if (next === "light" || next === "dark") update(next);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreferences() {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => theme,
    () => theme,
  );
  return { theme: snapshot, setTheme };
}

export function PreferencesSync() {
  useEffect(() => {
    update(readTheme(), false);
    const sync = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null)
        update(readTheme(), false);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return null;
}
