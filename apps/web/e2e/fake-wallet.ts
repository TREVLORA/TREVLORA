import type { Browser, BrowserContext, Page } from "@playwright/test";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";

declare global {
  interface Window {
    rabet?: unknown;
    __sign?: (xdr: string) => Promise<string>;
  }
}

/** A funded-on-demand Testnet account. Keys are generated per run, never committed. */
export function newAccount(): Keypair {
  return Keypair.random();
}

export async function fundWithFriendbot(kp: Keypair): Promise<void> {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot returned ${res.status}`);
}

/**
 * Give a browser context a fake Rabet wallet that signs with `kp`, already connected.
 * The app talks to it exactly as it would to a real wallet extension.
 */
export async function installFakeWallet(context: BrowserContext, kp: Keypair): Promise<void> {
  await context.exposeFunction("__sign", (xdr: string) => {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    tx.sign(kp);
    return tx.toXDR();
  });
  await context.addInitScript((publicKey) => {
    window.rabet = {
      connect: async () => ({ publicKey }),
      sign: async (xdr: string) => ({ xdr: await window.__sign!(xdr) }),
    };
    localStorage.setItem("trevlora:wallet", JSON.stringify({ walletId: "rabet" }));
  }, kp.publicKey());
}

/** A new person: their own browser context, with a connected fake wallet. */
export async function personPage(browser: Browser, kp: Keypair): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await installFakeWallet(context, kp);
  return context.newPage();
}
