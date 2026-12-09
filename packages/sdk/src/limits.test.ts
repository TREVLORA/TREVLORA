import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MAX_DELIVERY_BYTES, MAX_TERMS_BYTES, MAX_TITLE_BYTES, containsNul, utf8Length } from "./limits.js";

describe("limits", () => {
  it("counts bytes, not characters", () => {
    expect(utf8Length("abc")).toBe(3);
    expect(utf8Length("é")).toBe(2);
    expect(utf8Length("€")).toBe(3);
    expect(utf8Length("😀")).toBe(4);
    expect(utf8Length("")).toBe(0);
  });

  it("finds a NUL character anywhere in the text", () => {
    expect(containsNul("abc")).toBe(false);
    expect(containsNul("")).toBe(false);
    expect(containsNul("a\u0000b")).toBe(true);
    expect(containsNul("\u0000")).toBe(true);
  });

  it("keeps the title limit in step with the contract", () => {
    const rust = readFileSync(new URL("../../../contracts/escrow/src/types.rs", import.meta.url), "utf8");
    const match = /pub const MAX_TITLE_BYTES: u32 = (\d+);/.exec(rust);
    expect(match, "MAX_TITLE_BYTES not found in types.rs").not.toBeNull();
    expect(MAX_TITLE_BYTES).toBe(Number(match![1]));
  });

  it("has sensible document limits", () => {
    expect(MAX_TERMS_BYTES).toBeGreaterThan(MAX_DELIVERY_BYTES);
  });
});
