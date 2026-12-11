/**
 * The app's colors, as chosen in Settings: dark unless the user picks light, or the device's own.
 * The page shows them by the data-theme attribute of its root element (src/ui/styles.css).
 */

import { STORAGE_KEY, type Theme } from "./settings";

const PREFERS_LIGHT = "(prefers-color-scheme: light)";

/** The page's background in each, for the browser's bar around the app. */
const BACKGROUND = { dark: "#141816", light: "#f5f4ef" };

/**
 * A script that the build puts at the start of each page (vite.config.ts, licensesPlugin.ts), so
 * that a light page isn't dark for a moment before the app starts.
 */
export const EARLY_THEME = `(() => {
  let theme;
  try { theme = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})).theme; } catch { /* nothing kept */ }
  const light = theme === "light" || (theme === "device" && matchMedia(${JSON.stringify(PREFERS_LIGHT)}).matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
})();`;

/** Shows a theme, and follows the device while it's "device"; returns how to stop. */
export function followTheme(theme: Theme): () => void {
  const device = matchMedia(PREFERS_LIGHT);
  const show = () => {
    const colors = theme === "light" || (theme === "device" && device.matches) ? "light" : "dark";
    document.documentElement.dataset.theme = colors;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BACKGROUND[colors]);
  };
  show();
  device.addEventListener("change", show);
  return () => device.removeEventListener("change", show);
}
