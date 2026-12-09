import { Asset, Networks } from "@stellar/stellar-sdk";

export interface NetworkConfig {
  name: "testnet" | "mainnet" | "custom";
  rpcUrl: string;
  networkPassphrase: string;
  /** Issuer of Circle's USDC on this network, if any. */
  usdcIssuer?: string;
  explorerUrl?: string;
}

export const TESTNET: NetworkConfig = {
  name: "testnet",
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  explorerUrl: "https://stellar.expert/explorer/testnet",
};

export const MAINNET: NetworkConfig = {
  name: "mainnet",
  rpcUrl: "https://mainnet.sorobanrpc.com",
  networkPassphrase: Networks.PUBLIC,
  usdcIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  explorerUrl: "https://stellar.expert/explorer/public",
};

/** Contract address of the Stellar Asset Contract for USDC on `network`. */
export function usdcContractId(network: NetworkConfig): string {
  if (!network.usdcIssuer) throw new Error(`No USDC issuer configured for ${network.name}`);
  return new Asset("USDC", network.usdcIssuer).contractId(network.networkPassphrase);
}

export function explorerTxUrl(network: NetworkConfig, txHash: string): string | undefined {
  return network.explorerUrl ? `${network.explorerUrl}/tx/${txHash}` : undefined;
}

export function explorerContractUrl(network: NetworkConfig, contractId: string): string | undefined {
  return network.explorerUrl ? `${network.explorerUrl}/contract/${contractId}` : undefined;
}

/**
 * Pick a network by name, with an optional RPC address (for a provider other than the default).
 * Throws on an unknown name, so a typo in a setting stops startup instead of quietly using Testnet.
 */
export function resolveNetwork(name = "testnet", rpcUrl?: string): NetworkConfig {
  const key = name.trim().toLowerCase();
  const base = key === "testnet" ? TESTNET : key === "mainnet" ? MAINNET : undefined;
  if (!base) throw new Error(`Unknown network "${name}". Use "testnet" or "mainnet".`);
  if (!rpcUrl) return base;
  if (!/^https?:\/\//.test(rpcUrl)) throw new Error(`RPC URL must start with http:// or https://, got "${rpcUrl}"`);
  return { ...base, rpcUrl };
}
