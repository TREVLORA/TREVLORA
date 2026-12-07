import { describe, expect, it } from "vitest";
import { fromBaseUnits, toBaseUnits, toHash32, usdcContractId, TESTNET, MAINNET, Trevlora } from "./index.js";

describe("amounts", () => {
  it("converts human amounts to 7-decimal base units", () => {
    expect(toBaseUnits("100")).toBe(1_000_000_000n);
    expect(toBaseUnits("12.5")).toBe(125_000_000n);
    expect(toBaseUnits("0.0000001")).toBe(1n);
    expect(toBaseUnits(250)).toBe(2_500_000_000n);
    expect(toBaseUnits(0.1)).toBe(1_000_000n);
  });

  it("rejects bad input", () => {
    for (const bad of ["", "-1", "1e3", "abc", "1.2.3", "0.00000001"]) {
      expect(() => toBaseUnits(bad), bad).toThrow(RangeError);
    }
    expect(() => toBaseUnits(Number.NaN)).toThrow(RangeError);
  });

  it("round-trips", () => {
    for (const s of ["0", "1", "100", "12.5", "0.0000001", "922337203685.4775807"]) {
      expect(fromBaseUnits(toBaseUnits(s))).toBe(s);
    }
    expect(fromBaseUnits(-15_000_000n)).toBe("-1.5");
  });
});

describe("hashing", () => {
  it("hashes text with sha256", async () => {
    const h = await toHash32("abc");
    expect(h.toString("hex")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("passes a 32-byte hex hash through unchanged", async () => {
    const hex = "ab".repeat(32);
    expect((await toHash32(hex)).toString("hex")).toBe(hex);
    expect((await toHash32("0x" + hex)).toString("hex")).toBe(hex);
  });
});

describe("networks", () => {
  it("derives USDC contract addresses", () => {
    const t = usdcContractId(TESTNET);
    const m = usdcContractId(MAINNET);
    expect(t).toMatch(/^C[A-Z2-7]{55}$/);
    expect(m).toMatch(/^C[A-Z2-7]{55}$/);
    expect(t).not.toBe(m);
  });
});

describe("Trevlora client", () => {
  it("requires a connected account for writes", async () => {
    const t = new Trevlora({ contractId: "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE" });
    await expect(t.raiseDispute(1, 0)).rejects.toThrow(/connect a wallet/);
  });
});
