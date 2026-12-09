import { describe, expect, it } from "vitest";
import { networkProblem, parseSavedWallet } from "./wallet-state";

describe("parseSavedWallet", () => {
  it("reads a good value", () => {
    expect(parseSavedWallet('{"walletId":"freighter"}')).toEqual({ walletId: "freighter" });
  });
  it("discards anything unusable instead of throwing", () => {
    for (const bad of [null, "", "not json", "null", "[]", "{}", '{"walletId":5}', '{"walletId":""}']) {
      expect(parseSavedWallet(bad)).toBeNull();
    }
  });
});

describe("networkProblem", () => {
  it("is silent when the network matches or is unknown", () => {
    expect(networkProblem("A", "A", "Testnet")).toBeNull();
    expect(networkProblem("A", undefined, "Testnet")).toBeNull();
  });
  it("names the network to switch to", () => {
    expect(networkProblem("A", "B", "Testnet")).toMatch(/Testnet/);
  });
});
