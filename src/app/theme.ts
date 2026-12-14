/* Light / dark theme — persisted locally. */
import { useSyncExternalStore } from "react";

export type ThemeMode = "light" | "dark";

const KEY = "dc-energy-theme";
const listeners = new Set<() => void>();
let mode: ThemeMode = readInitial();

function readInitial(): ThemeMode {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* ignore */ }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function emit() {
  listeners.forEach((l) => l());
}

export function applyTheme(next: ThemeMode) {
  mode = next;
  document.documentElement.setAttribute("data-theme", next);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", next === "dark" ? "#0b0c0f" : "#f3f4f7");
  try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
  emit();
}

/** Call once at startup (before paint if possible). */
export function initTheme() {
  applyTheme(mode);
}

/** Shows `preview` on screen without saving it; `previewTheme(null)` returns to the saved theme. */
export function previewTheme(preview: ThemeMode | null) {
  document.documentElement.setAttribute("data-theme", preview ?? mode);
}

export function getTheme(): ThemeMode {
  return mode;
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = mode === "dark" ? "light" : "dark";
  applyTheme(next);
  return next;
}

export function subscribeTheme(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function useTheme(): ThemeMode {
  return useSyncExternalStore(subscribeTheme, getTheme, () => "light");
}
