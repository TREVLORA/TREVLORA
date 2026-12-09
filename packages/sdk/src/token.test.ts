import { describe, expect, it } from "vitest";
import { nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { readTokenDecimals } from "./token.js";

const TOKEN = "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE";
const PASS = "Test SDF Network ; September 2015";
const answer = (sim: unknown) => ({ simulateTransaction: async () => sim as any });
const success = (n: number) => ({ result: { retval: nativeToScVal(n, { type: "u32" }) }, _parsed: true });

describe("readTokenDecimals", () => {
  it("reads 6 and 7", async () => {
    expect(await readTokenDecimals(answer(success(6)), PASS, TOKEN)).toBe(6);
    expect(await readTokenDecimals(answer(success(7)), PASS, TOKEN)).toBe(7);
  });
  it("refuses a failed simulation", async () => {
    const failed = { error: "HostError", _parsed: true } satisfies Partial<rpc.Api.SimulateTransactionErrorResponse> as unknown;
    await expect(readTokenDecimals(answer(failed), PASS, TOKEN)).rejects.toThrow(/Could not read/);
  });
  it("refuses an answer that is not a sensible number of decimals", async () => {
    await expect(readTokenDecimals(answer(success(200)), PASS, TOKEN)).rejects.toThrow(/unusable/);
  });
});
