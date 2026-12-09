import { Trevlora, TESTNET, type EscrowView, type NetworkConfig } from "@trevlora/sdk";

/** What the API needs from the chain. Faked in tests. */
export interface ChainReader {
  /** Returns null when the escrow doesn't exist. */
  getEscrow(id: bigint): Promise<EscrowView | null>;
  /** Resolves if the RPC node answers, rejects if not. Used by the readiness check. */
  ping?(): Promise<void>;
  /** Reads something from the contract, so a wrong address or network shows up. Used at startup. */
  checkContract?(): Promise<void>;
}

/** The Stellar RPC node did not answer in time. The API reports it as 503 with `Retry-After`. */
export class ChainUnavailableError extends Error {
  constructor(what: string, ms: number) {
    super(`${what} did not answer within ${ms} ms`);
    this.name = "ChainUnavailableError";
  }
}

/** Reject with `ChainUnavailableError` if `work` takes longer than `ms`. 0 means no limit. */
export function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  if (ms <= 0) return work;
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ChainUnavailableError(what, ms)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export function sdkChainReader(
  contractId: string,
  network: NetworkConfig = TESTNET,
  { timeoutMs = 8_000 }: { timeoutMs?: number } = {},
): ChainReader {
  const t = new Trevlora({ contractId, network });
  return {
    async getEscrow(id) {
      try {
        return await withTimeout(t.getEscrow(id), timeoutMs, "The Stellar RPC node");
      } catch (e) {
        if ((e as { code?: string }).code === "EscrowNotFound") return null;
        throw e;
      }
    },
    async checkContract() {
      await withTimeout(t.escrowCount(), timeoutMs, "The Stellar RPC node");
    },
    async ping() {
      await withTimeout(t.rpc.getHealth(), timeoutMs, "The Stellar RPC node");
    },
  };
}

/** The configured contract can't be read on the configured network. */
export class ContractMismatchError extends Error {
  constructor(contractId: string, network: string, cause: unknown) {
    super(`The contract ${contractId} can't be read on ${network}. Check NETWORK and TREVLORA_CONTRACT_ID match.`, { cause });
    this.name = "ContractMismatchError";
  }
}

/**
 * Refuse to start against a contract that isn't there. A simulation failure means the node
 * answered and the contract (or its method) doesn't exist on this network. If the node itself
 * can't be reached we can't tell, so start anyway and let `/ready` report it.
 */
export async function verifyContract(
  chain: ChainReader,
  contractId: string,
  network: string,
  warn: (message: string) => void = (m) => console.warn(m),
): Promise<void> {
  if (!chain.checkContract) return;
  try {
    await chain.checkContract();
  } catch (e) {
    if (e instanceof ChainUnavailableError || !/simulation failed/i.test((e as Error)?.message ?? "")) {
      warn(`Couldn't confirm the contract on ${network} (${(e as Error)?.message ?? e}). Starting anyway; /ready will report the node.`);
      return;
    }
    throw new ContractMismatchError(contractId, network, e);
  }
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
