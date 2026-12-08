import { Trevlora, TESTNET, type EscrowView, type NetworkConfig } from "@trevlora/sdk";

/** What the API needs from the chain. Faked in tests. */
export interface ChainReader {
  /** Returns null when the escrow doesn't exist. */
  getEscrow(id: bigint): Promise<EscrowView | null>;
}

export function sdkChainReader(contractId: string, network: NetworkConfig = TESTNET): ChainReader {
  const t = new Trevlora({ contractId, network });
  return {
    async getEscrow(id) {
      try {
        return await t.getEscrow(id);
      } catch (e) {
        if ((e as { code?: string }).code === "EscrowNotFound") return null;
        throw e;
      }
    },
  };
}

/** Reads escrows through a short-lived cache. */
export interface EscrowSource {
  /** May be a few seconds old. Fine for showing documents. */
  get(id: bigint): Promise<EscrowView | null>;
  /** Always asks the chain. Use it when the answer decides whether something is accepted. */
  fresh(id: bigint): Promise<EscrowView | null>;
}

/**
 * Every document request needs the escrow from the chain, which is a Stellar RPC call. Without a
 * cache, anyone with a session could make the service spend its RPC allowance on arbitrary ids.
 * This keeps answers for `ttlMs`, shares one call between requests for the same id that arrive
 * together, and never caches a failure. Uploads use `fresh`, because they must see a delivery
 * that was submitted on-chain a moment ago.
 */
export function cacheEscrows(
  chain: ChainReader,
  { ttlMs, maxEntries = 500 }: { ttlMs: number; maxEntries?: number },
  now: () => number = Date.now,
): EscrowSource {
  const cache = new Map<string, { at: number; value: EscrowView | null }>();
  const inflight = new Map<string, Promise<EscrowView | null>>();

  const remember = (key: string, value: EscrowView | null) => {
    cache.delete(key); // re-insert so the oldest entry is always first
    cache.set(key, { at: now(), value });
    while (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
    return value;
  };

  return {
    async get(id) {
      if (ttlMs <= 0) return chain.getEscrow(id);
      const key = id.toString();
      const hit = cache.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value;
      let pending = inflight.get(key);
      if (!pending) {
        pending = chain
          .getEscrow(id)
          .then((v) => remember(key, v))
          .finally(() => inflight.delete(key));
        inflight.set(key, pending);
      }
      return pending;
    },
    async fresh(id) {
      const value = await chain.getEscrow(id);
      if (ttlMs > 0) remember(id.toString(), value);
      return value;
    },
  };
}
