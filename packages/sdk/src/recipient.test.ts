import { describe, expect, it } from "vitest";
import { Asset, Keypair } from "@stellar/stellar-sdk";
import { checkRecipient } from "./recipient.js";
import { TESTNET, usdcContractId } from "./networks.js";

const account = Keypair.random().publicKey();
const XLM = Asset.native().contractId(TESTNET.networkPassphrase);
const USDC = usdcContractId(TESTNET);

const accountEntry = { val: { switch: () => ({ name: "account" }) } };
const trustline = (flags: number) => ({ val: { switch: () => ({ name: "trustline" }), trustLine: () => ({ flags: () => flags }) } });
const ledger = (entries: unknown[]) => ({ getLedgerEntries: async () => ({ entries }) }) as never;

describe("checkRecipient", () => {
  it("accepts an existing account for XLM", async () => {
    expect(await checkRecipient(ledger([accountEntry]), TESTNET, account, XLM)).toEqual({ canReceive: true, checked: true });
  });

  it("flags a missing account", async () => {
    expect(await checkRecipient(ledger([]), TESTNET, account, XLM)).toEqual({ canReceive: false, problem: "NoAccount", checked: true });
    expect((await checkRecipient(ledger([]), TESTNET, account, USDC)).problem).toBe("NoAccount");
  });

  it("flags an account with no USDC trustline", async () => {
    expect(await checkRecipient(ledger([accountEntry]), TESTNET, account, USDC)).toEqual({ canReceive: false, problem: "NoTrustline", checked: true });
  });

  it("flags a trustline the issuer has not authorised", async () => {
    expect((await checkRecipient(ledger([accountEntry, trustline(0)]), TESTNET, account, USDC)).problem).toBe("NotAuthorized");
  });

  it("accepts an account with an authorised USDC trustline", async () => {
    expect(await checkRecipient(ledger([accountEntry, trustline(1)]), TESTNET, account, USDC)).toEqual({ canReceive: true, checked: true });
  });

  it("asks the ledger for the account, and also the trustline only for USDC", async () => {
    const asked: number[] = [];
    const server = { getLedgerEntries: async (...keys: unknown[]) => { asked.push(keys.length); return { entries: [accountEntry, trustline(1)] }; } } as never;
    await checkRecipient(server, TESTNET, account, XLM);
    await checkRecipient(server, TESTNET, account, USDC);
    expect(asked).toEqual([1, 2]);
  });

  it("does not claim to have checked a token it doesn't know, or a contract address", async () => {
    const never = { getLedgerEntries: async () => { throw new Error("should not be called"); } } as never;
    expect(await checkRecipient(never, TESTNET, account, "CSOMEOTHERTOKEN")).toEqual({ canReceive: true, checked: false });
    expect((await checkRecipient(never, TESTNET, "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE", USDC)).canReceive).toBe(true);
  });
});
