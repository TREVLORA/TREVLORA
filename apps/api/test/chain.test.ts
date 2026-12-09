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

import { cacheEscrows } from "../src/chain.js";
import type { EscrowView } from "@trevlora/sdk";

describe("cacheEscrows", () => {
  const view = (n: number) => ({ id: BigInt(n) }) as unknown as EscrowView;
  const counting = () => {
    const calls: bigint[] = [];
    return { calls, chain: { getEscrow: async (id: bigint) => { calls.push(id); return id === 9n ? null : view(Number(id)); } } };
  };

  it("makes one chain call for many rapid reads of the same escrow", async () => {
    const { calls, chain } = counting();
    const src = cacheEscrows(chain, { ttlMs: 5000 });
    await Promise.all(Array.from({ length: 50 }, () => src.get(1n)));
    await src.get(1n);
    expect(calls).toEqual([1n]);
  });

  it("asks again once the entry is older than the ttl", async () => {
    const { calls, chain } = counting();
    let t = 0;
    const src = cacheEscrows(chain, { ttlMs: 1000 }, () => t);
    await src.get(1n);
    t = 999; await src.get(1n);
    t = 1000; await src.get(1n);
    expect(calls).toEqual([1n, 1n]);
  });

  it("remembers that an escrow does not exist", async () => {
    const { calls, chain } = counting();
    const src = cacheEscrows(chain, { ttlMs: 5000 });
    expect(await src.get(9n)).toBeNull();
    expect(await src.get(9n)).toBeNull();
    expect(calls).toEqual([9n]);
  });

  it("does not cache a failure", async () => {
    let n = 0;
    const src = cacheEscrows({ getEscrow: async () => { if (n++ === 0) throw new Error("rpc down"); return view(1); } }, { ttlMs: 5000 });
    await expect(src.get(1n)).rejects.toThrow("rpc down");
    expect(await src.get(1n)).toEqual(view(1));
  });

  it("fresh always asks the chain, and updates what later reads see", async () => {
    let current = view(1);
    const src = cacheEscrows({ getEscrow: async () => current }, { ttlMs: 5000 });
    expect(await src.get(1n)).toBe(current);
    current = view(1);
    expect(await src.get(1n)).not.toBe(current); // still the cached one
    expect(await src.fresh(1n)).toBe(current);
    expect(await src.get(1n)).toBe(current);
  });

  it("keeps at most maxEntries, dropping the oldest", async () => {
    const { calls, chain } = counting();
    const src = cacheEscrows(chain, { ttlMs: 5000, maxEntries: 2 });
    await src.get(1n); await src.get(2n); await src.get(3n);
    await src.get(1n); // was evicted
    expect(calls).toEqual([1n, 2n, 3n, 1n]);
  });

  it("is off when ttl is 0", async () => {
    const { calls, chain } = counting();
    const src = cacheEscrows(chain, { ttlMs: 0 });
    await src.get(1n); await src.get(1n);
    expect(calls).toEqual([1n, 1n]);
  });
});

import { ChainUnavailableError, withTimeout } from "../src/chain.js";

describe("withTimeout", () => {
  it("passes a timely answer through", async () => {
    await expect(withTimeout(Promise.resolve(5), 50, "x")).resolves.toBe(5);
  });
  it("rejects with ChainUnavailableError when the work is too slow", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "The node")).rejects.toBeInstanceOf(ChainUnavailableError);
  });
  it("does not limit when ms is 0", async () => {
    await expect(withTimeout(new Promise((r) => setTimeout(() => r("late"), 20)), 0, "x")).resolves.toBe("late");
  });
});

describe("sdkChainReader timeouts", () => {
  it("gives up on an RPC node that never answers", async () => {
    impl = () => new Promise(() => {});
    await expect(sdkChainReader("C1", undefined, { timeoutMs: 10 }).getEscrow(1n)).rejects.toBeInstanceOf(ChainUnavailableError);
  });
});

import { ContractMismatchError, verifyContract } from "../src/chain.js";

describe("verifyContract", () => {
  const withCheck = (checkContract: () => Promise<void>) => ({ getEscrow: async () => null, checkContract });
  it("passes when the contract can be read", async () => {
    await expect(verifyContract(withCheck(async () => {}), "C1", "testnet")).resolves.toBeUndefined();
  });
  it("refuses a contract the node says does not exist", async () => {
    const chain = withCheck(async () => { throw new Error('Transaction simulation failed: "HostError: Error(Storage, MissingValue)"'); });
    await expect(verifyContract(chain, "C1", "mainnet")).rejects.toBeInstanceOf(ContractMismatchError);
  });
  it("starts anyway, with a warning, when the node can't be reached", async () => {
    const warn = vi.fn();
    await verifyContract(withCheck(async () => { throw new Error("fetch failed"); }), "C1", "testnet", warn);
    await verifyContract(withCheck(async () => { throw new ChainUnavailableError("node", 1); }), "C1", "testnet", warn);
    expect(warn).toHaveBeenCalledTimes(2);
  });
  it("does nothing for a reader that can't check", async () => {
    await expect(verifyContract({ getEscrow: async () => null }, "C1", "testnet")).resolves.toBeUndefined();
  });
});
