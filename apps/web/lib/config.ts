import { Asset } from "@stellar/stellar-sdk";
import { TESTNET, usdcContractId, type NetworkConfig } from "@trevlora/sdk";

export const NETWORK: NetworkConfig = TESTNET;

/** Trevlora escrow contract on Stellar Testnet (see scripts/deploy-testnet.sh). */
export const CONTRACT_ID =
  process.env.NEXT_PUBLIC_TREVLORA_CONTRACT_ID ??
  "CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO";

export interface TokenInfo {
  symbol: string;
  id: string;
  note: string;
}

export const TOKENS: TokenInfo[] = [
  { symbol: "USDC", id: usdcContractId(NETWORK), note: "Circle USDC. Needs a trustline and the Circle testnet faucet." },
  {
    symbol: "XLM",
    id: Asset.native().contractId(NETWORK.networkPassphrase),
    note: "Native lumens. Easiest for trying Trevlora on Testnet.",
  },
];

export function tokenSymbol(id: string): string {
  return TOKENS.find((t) => t.id === id)?.symbol ?? `${id.slice(0, 4)}…${id.slice(-4)}`;
}

/** localStorage key for agreement text the creator typed (only its hash is on-chain). */
export function termsKey(id: bigint | string) {
  return `trevlora:terms:${CONTRACT_ID}:${id}`;
}
