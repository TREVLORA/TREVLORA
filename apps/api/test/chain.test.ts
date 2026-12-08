import { describe, expect, it, vi } from "vitest";

// A plain function, not vi.fn: vitest records errors thrown by spies and fails the test for them.
let impl: (id: bigint) => Promise<unknown> = async () => null;
vi.mock("@trevlora/sdk", async (orig) => ({
  ...(await orig<typeof import("@trevlora/sdk")>()),
  Trevlora: class {
    getEscrow(id: bigint) {
      return impl(id);
    }
  },
}));

const { sdkChainReader } = await import("../src/chain.js");

describe("sdkChainReader", () => {
  it("returns the escrow the SDK reads", async () => {
    const seen: bigint[] = [];
    impl = async (id) => (seen.push(id), { id });
    expect(await sdkChainReader("C1").getEscrow(1n)).toEqual({ id: 1n });
    expect(seen).toEqual([1n]);
  });

  it("maps EscrowNotFound to null", async () => {
    impl = async () => {
      throw Object.assign(new Error("nope"), { code: "EscrowNotFound" });
    };
    expect(await sdkChainReader("C1").getEscrow(9n)).toBeNull();
  });

  it("rethrows every other failure", async () => {
    const err = Object.assign(new Error("rpc down"), { code: "TransactionFailed" });
    impl = async () => {
      throw err;
    };
    await expect(sdkChainReader("C1").getEscrow(1n)).rejects.toBe(err);
  });
});
