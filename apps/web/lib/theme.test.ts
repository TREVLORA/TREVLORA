import { describe, expect, it } from "vitest";
import { otherTheme, resolveTheme, THEME_INIT_SCRIPT, THEME_KEY } from "./theme";

describe("resolveTheme", () => {
  it("honours a saved choice over the system preference", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("falls back to the system preference", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(undefined, false)).toBe("light");
  });
  it("ignores junk in storage", () => {
    expect(resolveTheme("blue", true)).toBe("dark");
    expect(resolveTheme("", false)).toBe("light");
    expect(resolveTheme("DARK", false)).toBe("light");
  });
});

describe("otherTheme", () => {
  it("flips", () => {
    expect(otherTheme("dark")).toBe("light");
    expect(otherTheme("light")).toBe("dark");
  });
});

describe("THEME_INIT_SCRIPT", () => {
  /** Run the script against a fake browser and return the theme it sets. */
  const run = (stored: string | null, prefersDark: boolean, storageThrows = false) => {
    const doc = { documentElement: { dataset: {} as Record<string, string> } };
    const localStorage = {
      getItem: (k: string) => {
        if (storageThrows) throw new Error("blocked");
        return k === THEME_KEY ? stored : null;
      },
    };
    const matchMedia = (q: string) => ({ matches: q.includes("dark") && prefersDark });
    new Function("document", "localStorage", "matchMedia", THEME_INIT_SCRIPT)(doc, localStorage, matchMedia);
    return doc.documentElement.dataset.theme;
  };

  it("agrees with resolveTheme for every combination", () => {
    for (const stored of [null, "light", "dark", "junk"]) {
      for (const prefersDark of [false, true]) {
        expect(run(stored, prefersDark), `${stored}/${prefersDark}`).toBe(resolveTheme(stored, prefersDark));
      }
    }
  });
  it("falls back to the system preference when storage is blocked", () => {
    expect(run("dark", false, true)).toBe("light");
    expect(run("light", true, true)).toBe("dark");
  });
});
