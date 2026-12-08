import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const tones = [...css.matchAll(/^\.tv-badge\[data-tone="(\w+)"\]/gm)].map((m) => m[1]);

describe("styles.css", () => {
  it("defines every badge tone", () => {
    expect(tones.sort()).toEqual(["amber", "blue", "emerald", "rose", "slate", "violet"]);
  });
  it("has a dark variant for every badge tone", () => {
    for (const tone of tones) {
      expect(css, tone).toContain(`[data-theme="dark"] .tv-badge[data-tone="${tone}"]`);
    }
  });
  it("makes buttons touch-sized on coarse pointers", () => {
    expect(css).toMatch(/@media \(pointer: coarse\)\s*{\s*\.tv-button\s*{\s*min-height: 2\.75rem/);
  });
  it("darkens the funds bar track", () => {
    expect(css).toContain('[data-theme="dark"] .tv-funds');
  });
});
