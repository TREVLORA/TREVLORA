import { describe, expect, it } from "vitest";
import { fromBaseUnits, STELLAR_DECIMALS, toBaseUnits } from "./amounts.js";

describe("toBaseUnits", () => {
  it("uses 7 decimals by default", () => {
    expect(STELLAR_DECIMALS).toBe(7);
    expect(toBaseUnits("1")).toBe(10_000_000n);
  });
  it("accepts fractions and pads them", () => {
    expect(toBaseUnits("0.5")).toBe(5_000_000n);
    expect(toBaseUnits("12.3456789")).toBe(123_456_789n);
    expect(toBaseUnits("0.0000001")).toBe(1n);
  });
  it("accepts numbers without exponent notation", () => {
    expect(toBaseUnits(100)).toBe(1_000_000_000n);
    expect(toBaseUnits(0.0000001)).toBe(1n);
    expect(toBaseUnits(1e21)).toBe(10n ** 28n);
  });
  it("trims whitespace", () => {
    expect(toBaseUnits("  7 ")).toBe(70_000_000n);
  });
  it("rejects negatives, junk and too much precision", () => {
    for (const bad of ["-1", "abc", "", "1.", ".5", "1,5", "1e3", "0.00000001"]) {
      expect(() => toBaseUnits(bad), bad).toThrow(RangeError);
    }
    expect(() => toBaseUnits(Number.NaN)).toThrow(RangeError);
    expect(() => toBaseUnits(Infinity)).toThrow(RangeError);
  });
  it("supports other decimal counts", () => {
    expect(toBaseUnits("1.5", 2)).toBe(150n);
    expect(() => toBaseUnits("1.555", 2)).toThrow(RangeError);
    expect(toBaseUnits("3", 0)).toBe(3n);
  });
});

describe("fromBaseUnits", () => {
  it("drops trailing zeros", () => {
    expect(fromBaseUnits(10_000_000n)).toBe("1");
    expect(fromBaseUnits(5_000_000n)).toBe("0.5");
    expect(fromBaseUnits(1n)).toBe("0.0000001");
    expect(fromBaseUnits(0n)).toBe("0");
  });
  it("handles negatives", () => {
    expect(fromBaseUnits(-15_000_000n)).toBe("-1.5");
  });
  it("round-trips arbitrary values", () => {
    for (const v of ["0", "1", "0.1234567", "999999999.9999999", "42.42"]) {
      expect(fromBaseUnits(toBaseUnits(v))).toBe(v);
    }
  });
});
