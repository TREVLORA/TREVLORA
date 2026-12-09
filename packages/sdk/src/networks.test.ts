import { describe, expect, it } from "vitest";
import { Networks } from "@stellar/stellar-sdk";
import { explorerContractUrl, explorerTxUrl, MAINNET, resolveNetwork, TESTNET, usdcContractId, type NetworkConfig } from "./networks.js";

describe("network presets", () => {
  it("use the right passphrases", () => {
    expect(TESTNET.networkPassphrase).toBe(Networks.TESTNET);
    expect(MAINNET.networkPassphrase).toBe(Networks.PUBLIC);
  });
  it("name themselves", () => {
    expect(TESTNET.name).toBe("testnet");
    expect(MAINNET.name).toBe("mainnet");
  });
});

describe("usdcContractId", () => {
  it("is a contract address and differs per network", () => {
    const t = usdcContractId(TESTNET);
    const m = usdcContractId(MAINNET);
    expect(t).toMatch(/^C[A-Z2-7]{55}$/);
    expect(m).toMatch(/^C[A-Z2-7]{55}$/);
    expect(t).not.toBe(m);
  });
  it("is deterministic", () => {
    expect(usdcContractId(TESTNET)).toBe(usdcContractId(TESTNET));
  });
  it("needs an issuer", () => {
    const custom: NetworkConfig = { name: "custom", rpcUrl: "http://x", networkPassphrase: "p" };
    expect(() => usdcContractId(custom)).toThrow(/No USDC issuer/);
  });
});

describe("explorer links", () => {
  it("build transaction and contract URLs", () => {
    expect(explorerTxUrl(TESTNET, "abc")).toBe("https://stellar.expert/explorer/testnet/tx/abc");
    expect(explorerContractUrl(MAINNET, "CXYZ")).toBe("https://stellar.expert/explorer/public/contract/CXYZ");
  });
  it("are undefined without an explorer", () => {
    const custom: NetworkConfig = { name: "custom", rpcUrl: "http://x", networkPassphrase: "p" };
    expect(explorerTxUrl(custom, "abc")).toBeUndefined();
    expect(explorerContractUrl(custom, "C")).toBeUndefined();
  });
});

describe("resolveNetwork", () => {
  it("defaults to testnet and knows both names, in any case", () => {
    expect(resolveNetwork()).toBe(TESTNET);
    expect(resolveNetwork("Mainnet")).toBe(MAINNET);
    expect(resolveNetwork(" testnet ")).toBe(TESTNET);
  });
  it("refuses an unknown name instead of falling back", () => {
    expect(() => resolveNetwork("mainet")).toThrow(/Unknown network/);
    expect(() => resolveNetwork("constructor")).toThrow(/Unknown network/);
  });
  it("accepts another RPC address for the same network", () => {
    const n = resolveNetwork("mainnet", "https://rpc.example.com");
    expect(n.rpcUrl).toBe("https://rpc.example.com");
    expect(n.networkPassphrase).toBe(MAINNET.networkPassphrase);
    expect(MAINNET.rpcUrl).not.toBe("https://rpc.example.com");
  });
  it("refuses an RPC address that is not a URL", () => {
    expect(() => resolveNetwork("testnet", "rpc.example.com")).toThrow(/http/);
  });
});
