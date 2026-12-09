import { describe, expect, it } from "vitest";
import { hiddenKey, parseHidden, serializeHidden } from "./hidden";

describe("hidden invitations", () => {
  it("round-trips ids in order", () => {
    expect(serializeHidden(new Set(["10", "2"]))).toBe('["2","10"]');
    expect([...parseHidden('["2","10"]')]).toEqual(["2", "10"]);
  });
  it("ignores damaged or unexpected data", () => {
    for (const bad of [null, "", "nope", "{}", "[1,2]", '["x","3"]']) expect(parseHidden(bad).has("x")).toBe(false);
    expect([...parseHidden('["x","3"]')]).toEqual(["3"]);
  });
  it("keeps a separate list per contract and account", () => {
    expect(hiddenKey("C1", "GA")).not.toBe(hiddenKey("C1", "GB"));
    expect(hiddenKey("C1", "GA")).toMatch(/^trevlora:hidden:/);
  });
});
