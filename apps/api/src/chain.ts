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
