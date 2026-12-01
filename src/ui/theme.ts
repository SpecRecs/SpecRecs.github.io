// Light/dark theme. With nothing stored the site follows the device setting (CSS media query); the
// header toggle stores an explicit choice, which the inline script in each page's <head> applies
// before first paint (see THEME_KEY there).
export const THEME_KEY = "specrecs.theme";
export type Theme = "light" | "dark";

export function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
}
