export type Theme = "light" | "dark";

export const THEME_KEY = "trevlora:theme";

/** The saved choice if there is a valid one, otherwise the system preference. */
export function resolveTheme(stored: string | null | undefined, prefersDark: boolean): Theme {
  if (stored === "light" || stored === "dark") return stored;
  return prefersDark ? "dark" : "light";
}

export const otherTheme = (t: Theme): Theme => (t === "dark" ? "light" : "dark");

/**
 * Runs in <head> before first paint so the page never flashes the wrong theme.
 * It must stay self-contained and mirror resolveTheme (a test keeps them in step).
 */
export const THEME_INIT_SCRIPT = `(function(){var s=null;try{s=localStorage.getItem(${JSON.stringify(THEME_KEY)});}catch(e){}var t=s==="light"||s==="dark"?s:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;})();`;

// ---- browser side: the theme lives on <html data-theme>, which every component can read.

const listeners = new Set<() => void>();

export function getTheme(): Theme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // storage blocked (private mode): the choice still applies until reload
  }
  listeners.forEach((l) => l());
}
