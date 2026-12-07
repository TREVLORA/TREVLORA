import { describe, expect, it } from "vitest";
import { countUpValue, easeOutCubic } from "./count-up";

describe("easeOutCubic", () => {
  it("runs from 0 to 1 and never overshoots", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });
  it("is fast at the start and slows down", () => {
    expect(easeOutCubic(0.25)).toBeGreaterThan(0.25);
    expect(easeOutCubic(0.5) - easeOutCubic(0.25)).toBeGreaterThan(easeOutCubic(1) - easeOutCubic(0.75));
  });
  it("only ever increases", () => {
    let last = -1;
    for (let t = 0; t <= 1; t += 0.05) {
      const v = easeOutCubic(t);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe("countUpValue", () => {
  it("starts at 0 and ends exactly on the target", () => {
    expect(countUpValue(12, 0, 800)).toBe(0);
    expect(countUpValue(12, 800, 800)).toBe(12);
    expect(countUpValue(12, 5000, 800)).toBe(12);
  });
  it("shows whole numbers in between", () => {
    for (let ms = 0; ms <= 800; ms += 40) {
      const v = countUpValue(12, ms, 800);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(12);
    }
  });
  it("handles degenerate input", () => {
    expect(countUpValue(0, 100, 800)).toBe(0);
    expect(countUpValue(-3, 100, 800)).toBe(0);
    expect(countUpValue(Number.NaN, 100, 800)).toBe(0);
    expect(countUpValue(5, 100, 0)).toBe(5);
  });
});
