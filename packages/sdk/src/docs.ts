import { Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import type { SignTransaction } from "./client.js";

export interface EscrowDocuments {
  /** The agreement text, if the client has uploaded it. */
  terms: { hash: string; content: string; createdAt: string } | null;
  /** Every delivery ever stored. `current` marks the one now awaiting review. */
  deliveries: { milestone: number; hash: string; content: string; createdAt: string; current: boolean }[];
}

export interface TrevloraDocsOptions {
  /** Base URL of the Trevlora API, e.g. `http://localhost:8787`. */
  apiUrl: string;
  publicKey: string;
  signTransaction: SignTransaction;
  /**
   * The network passphrase of the network you expect (for example `TESTNET.networkPassphrase`).
   * If the API's sign-in challenge names a different one, the SDK refuses to sign it.
   */
  networkPassphrase?: string;
  /** Give up on a request after this many milliseconds. Default 15000; 0 means never. */
  timeoutMs?: number;
  /** Reuse a session across page loads, e.g. `sessionStorage`. */
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

/** An escrow as the indexer last saw it. Read the escrow itself from the chain for its current state. */
export interface IndexedEscrow {
  id: number;
  client: string;
  freelancer: string;
  arbiter: string | null;
  status: string;
  updatedAt: string;
}

/** A stored event. Amounts and hashes in `data` are strings (decimal and hex), not bigints. */
export interface IndexedEvent {
  id: string;
  type: string;
  ledger: number;
  at: string;
  txHash: string;
  data: Record<string, unknown>;
}

export class TrevloraApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "TrevloraApiError";
  }
}

/**
 * Client for the Trevlora document service, which stores agreement text and
 * delivery links that only exist on-chain as hashes. The service accepts a
 * document only if its SHA-256 matches the on-chain hash, and only shows it to
 * the escrow's parties. Sign-in uses SEP-10: your wallet signs a challenge.
 */
export class TrevloraDocs {
  private token: string | null;
  private readonly storageKey: string;

  constructor(private readonly opts: TrevloraDocsOptions) {
    this.storageKey = `trevlora:session:${opts.apiUrl}:${opts.publicKey}`;
    this.token = opts.storage?.getItem(this.storageKey) ?? null;
  }

  get signedIn(): boolean {
    return this.token !== null;
  }

  /** Ask the wallet to sign a challenge and start a session. */
  async signIn(): Promise<void> {
    const base = this.opts.apiUrl;
    const ch = await this.fetch(`/auth/challenge?account=${this.opts.publicKey}`, { auth: false });
    const { transaction, network_passphrase } = (await ch.json()) as { transaction: string; network_passphrase: string };
    if (this.opts.networkPassphrase && network_passphrase !== this.opts.networkPassphrase) {
      throw new Error(`Refusing to sign: ${base} asked for a different network than this app uses`);
    }
    // Never sign anything but a SEP-10 challenge: sequence 0, no funds at risk.
    const parsed = TransactionBuilder.fromXDR(transaction, network_passphrase) as Transaction;
    if (parsed.sequence !== "0") throw new Error(`Refusing to sign an unexpected transaction from ${base}`);
    const signedTxXdr = await this.sign(transaction, network_passphrase);
    const res = await this.fetch("/auth/token", { method: "POST", body: { transaction: signedTxXdr }, auth: false });
    const { token } = (await res.json()) as { token: string };
    this.token = token;
    this.opts.storage?.setItem(this.storageKey, token);
  }

  /** Sign with a wallet function, a `Signer` object (e.g. `basicNodeSigner`) or a `Keypair`. */
  private async sign(xdr: string, networkPassphrase: string): Promise<string> {
    const s = this.opts.signTransaction;
    if (typeof s === "function") {
      return (await s(xdr, { networkPassphrase, address: this.opts.publicKey })).signedTxXdr;
    }
    // Duck-typed on purpose: `instanceof Keypair` fails when an app bundles two copies of stellar-sdk.
    if ("signTransaction" in s && typeof s.signTransaction === "function") {
      return (await s.signTransaction(xdr, { networkPassphrase, address: this.opts.publicKey })).signedTxXdr;
    }
    const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
    tx.sign(s as Parameters<Transaction["sign"]>[0]);
    return tx.toXDR();
  }

  /**
   * Forget the session here, and tell the service to end it so a copy of the token stops working.
   * The service call is best effort: signing out here never waits for it or fails because of it.
   */
  signOut(): void {
    const token = this.token;
    this.token = null;
    this.opts.storage?.removeItem(this.storageKey);
    if (token) void this.revoke(token, "/auth/logout");
  }

  /** End every session this wallet has on the service, on every device. Needs a live session. */
  async signOutEverywhere(): Promise<void> {
    await this.fetch("/auth/logout-all", { method: "POST", body: {} });
    this.token = null;
    this.opts.storage?.removeItem(this.storageKey);
  }

  private async revoke(token: string, path: string): Promise<void> {
    try {
      await fetch(this.opts.apiUrl.replace(/\/$/, "") + path, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      // Best effort: the token still expires by itself.
    }
  }

  /** Any party (client, freelancer or arbiter). `content` must be exactly the text whose hash was passed to `createEscrow`. */
  async uploadTerms(escrowId: bigint | number, content: string): Promise<void> {
    await this.authed(`/escrows/${escrowId}/terms`, { method: "PUT", body: { content } });
  }

  /** Freelancer only, after `submitMilestone`. `content` must be exactly what was submitted. */
  async uploadDelivery(escrowId: bigint | number, milestone: number, content: string): Promise<void> {
    await this.authed(`/escrows/${escrowId}/milestones/${milestone}/delivery`, { method: "PUT", body: { content } });
  }

  /**
   * Delete everything this wallet uploaded for the escrow (its terms and deliveries). Other
   * people's documents are untouched. The on-chain fingerprints are unaffected, so the same text
   * can be uploaded again. Resolves to how many documents were removed.
   */
  async deleteMyDocuments(escrowId: bigint | number): Promise<number> {
    const res = await this.authed(`/escrows/${escrowId}/documents`, { method: "DELETE" });
    return ((await res.json()) as { deleted: number }).deleted;
  }

  /**
   * Parties only. With `interactive: false` it never opens the wallet: if there is
   * no valid session it throws a `TrevloraApiError` with status 401 instead.
   */
  async getDocuments(escrowId: bigint | number, opts: { interactive?: boolean } = {}): Promise<EscrowDocuments> {
    const res = await this.authed(`/escrows/${escrowId}/documents`, {}, opts.interactive ?? true);
    return (await res.json()) as EscrowDocuments;
  }

  /**
   * Escrows the indexer has stored for `party` (any role), newest first. No sign-in needed: it is
   * public chain data. Throws a `TrevloraApiError` (503 when the server runs no indexer), so a
   * caller can fall back to reading the chain. `indexedLedger` is how far the indexer has read, and
   * `newestIndexedId` is the highest escrow id it knows of, so a caller can read newer ones itself.
   */
  async indexedEscrows(party: string, opts: { limit?: number } = {}): Promise<{ escrows: IndexedEscrow[]; indexedLedger: number | null; newestIndexedId: number }> {
    const q = new URLSearchParams({ party, ...(opts.limit ? { limit: String(opts.limit) } : {}) });
    return (await (await this.fetch(`/indexer/escrows?${q}`, { auth: false })).json()) as { escrows: IndexedEscrow[]; indexedLedger: number | null; newestIndexedId: number };
  }

  /** The stored history of an escrow, oldest first. Unlike the RPC node it keeps events older than about 7 days. */
  async indexedEvents(escrowId: bigint | number): Promise<IndexedEvent[]> {
    const res = await this.fetch(`/indexer/escrows/${escrowId}/events`, { auth: false });
    return ((await res.json()) as { events: IndexedEvent[] }).events;
  }

  // Sign in on first use, and once more if the session has expired.
  private async authed(path: string, init: { method?: string; body?: unknown } = {}, interactive = true): Promise<Response> {
    if (!this.token) {
      if (!interactive) throw new TrevloraApiError(401, "Sign in required");
      await this.signIn();
    }
    try {
      return await this.fetch(path, init);
    } catch (e) {
      if (e instanceof TrevloraApiError && e.status === 401) {
        this.signOut();
        if (!interactive) throw e;
        await this.signIn();
        return this.fetch(path, init);
      }
      throw e;
    }
  }

  private async fetch(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<Response> {
    const timeoutMs = this.opts.timeoutMs ?? 15_000;
    let res: Response;
    try {
      res = await fetch(this.opts.apiUrl.replace(/\/$/, "") + path, {
        method: init.method ?? "GET",
        headers: {
          ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(init.auth !== false && this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined,
      });
    } catch (e) {
      if ((e as Error)?.name === "TimeoutError") {
        throw new TrevloraApiError(408, `The document service did not answer within ${Math.round(timeoutMs / 1000)} seconds`);
      }
      throw e;
    }
    if (!res.ok) {
      const message = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? res.statusText;
      throw new TrevloraApiError(res.status, message);
    }
    return res;
  }
}
