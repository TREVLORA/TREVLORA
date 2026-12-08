import { afterEach, describe, expect, it, vi } from "vitest";
import { getTxPhase, phaseText, setTxPhase, subscribeTxPhase } from "./tx-status";

afterEach(() => setTxPhase("idle"));

describe("tx phase store", () => {
  it("starts idle and notifies listeners only when the phase changes", () => {
    expect(getTxPhase()).toBe("idle");
    const seen = vi.fn();
    const off = subscribeTxPhase(seen);
    setTxPhase("signing");
    setTxPhase("signing");
    setTxPhase("confirming");
    expect(seen).toHaveBeenCalledTimes(2);
    expect(getTxPhase()).toBe("confirming");
    off();
    setTxPhase("idle");
    expect(seen).toHaveBeenCalledTimes(2);
  });
});

describe("phaseText", () => {
  it("says nothing when idle", () => {
    expect(phaseText("idle")).toBeNull();
  });

  it("tells the person to use their wallet while signing", () => {
    expect(phaseText("signing")).toMatch(/wallet/i);
  });

  it("reassures while confirming, and admits when it is slow", () => {
    expect(phaseText("confirming", 3)).toMatch(/few seconds/);
    expect(phaseText("confirming", 25)).toMatch(/slower than usual/);
  });
});
