import { describe, expect, it } from "vitest";
import { shouldRefresh } from "./use-auto-refresh";

describe("shouldRefresh", () => {
  it("refreshes a visible page with nothing running", () => {
    expect(shouldRefresh({ visible: true, paused: false })).toBe(true);
  });
  it("waits while the tab is hidden", () => {
    expect(shouldRefresh({ visible: false, paused: false })).toBe(false);
  });
  it("waits during an action", () => {
    expect(shouldRefresh({ visible: true, paused: true })).toBe(false);
  });
});
