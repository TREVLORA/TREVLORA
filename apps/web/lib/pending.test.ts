import { describe, expect, it } from "vitest";
import { TrevloraError } from "@trevlora/sdk";
import { pendingHash, settle } from "./pending";

describe("pendingHash", () => {
  it("returns the hash only for an unknown outcome", () => {
    expect(pendingHash(new TrevloraError("TransactionPending", "x", undefined, "abc"))).toBe("abc");
    expect(pendingHash(new TrevloraError("TransactionPending", "x"))).toBeNull();
    expect(pendingHash(new TrevloraError("NetworkRejected", "x", undefined, "abc"))).toBeNull();
    expect(pendingHash(new Error("timeout"))).toBeNull();
    expect(pendingHash(undefined)).toBeNull();
  });
});

describe("settle", () => {
  it("confirms with the contract's return value", () => {
    expect(settle<bigint>({ status: "SUCCESS", txHash: "h", returnValue: 7n })).toEqual({ kind: "confirmed", value: 7n, txHash: "h" });
  });
  it("says a failed transaction changed nothing", () => {
    expect(settle({ status: "FAILED", txHash: "h" })).toEqual({ kind: "failed", txHash: "h" });
  });
  it("stays unconfirmed when the network has no answer, which must block a retry", () => {
    expect(settle({ status: "NOT_FOUND", txHash: "h" })).toEqual({ kind: "unconfirmed", txHash: "h" });
  });
});
