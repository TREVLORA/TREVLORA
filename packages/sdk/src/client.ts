import { Buffer } from "buffer";
import type { ClientOptions } from "@stellar/stellar-sdk/contract";
import {
  Client as EscrowContract,
  EscrowStatus,
  MilestoneStatus,
  type Escrow as RawEscrow,
  type Milestone as RawMilestone,
} from "./generated.js";
import { fromBaseUnits, STELLAR_DECIMALS, toBaseUnits } from "./amounts.js";
import { readTokenDecimals } from "./token.js";
import { retryOnRateLimit } from "./retry.js";
import { validateCreateEscrow } from "./validate.js";
import { contentHash, parseHash32, type ContentInput } from "./hash.js";
import { explorerTxUrl, TESTNET, type NetworkConfig } from "./networks.js";
import { fetchEscrowEvents, type EscrowEvent } from "./events.js";
import { checkRecipient, type RecipientCheck } from "./recipient.js";
import { rpc, scValToNative } from "@stellar/stellar-sdk";
import { AssembledTransaction, SentTransaction } from "@stellar/stellar-sdk/contract";
import { ERROR_MESSAGES, TrevloraError, type TrevloraErrorCode } from "./errors.js";

export type EscrowStatusName = keyof typeof EscrowStatus;
export type MilestoneStatusName = keyof typeof MilestoneStatus;

/** Signs a transaction XDR; compatible with Stellar Wallets Kit and Freighter. */
export type SignTransaction = NonNullable<ClientOptions["signTransaction"]>;

export interface TrevloraOptions {
  /** Address (C...) of the deployed Trevlora escrow contract. */
  contractId: string;
  /** Defaults to Stellar Testnet. */
  network?: NetworkConfig;
  /** The connected account (G...). Required for any write. */
  publicKey?: string;
  /** Wallet signer. Required for any write. */
  signTransaction?: SignTransaction;
  /**
   * Force one decimals value for every token. Normally leave it out: each token's own `decimals()`
   * is read from its contract and cached, and a token that can't be read is refused.
   */
  decimals?: number;
  /** Allow plain-HTTP RPC (local development only). */
  allowHttp?: boolean;
  /** Seconds a built transaction stays valid for. Defaults to the Stellar SDK's own (300). */
  timeoutInSeconds?: number;
  /** Maximum fee per operation in stroops, as a string. Defaults to the network minimum, then adds the simulated resource fee. */
  fee?: string;
  /** How many more times to try when the RPC answers 429 "too many requests". Default 3; 0 turns it off. */
  rpcRetries?: number;
}

export interface MilestoneParams {
  title: string;
  /** Human amount, e.g. "100" or "12.50". */
  amount: string | number;
  /** Optional deadline. After it passes with no delivery, the client may reclaim the milestone. */
  deadline?: Date | number;
}

export interface CreateEscrowParams {
  /** Defaults to the connected account. */
  client?: string;
  freelancer: string;
  /** Token contract address (e.g. from `usdcContractId(network)`). */
  token: string;
  /** Optional neutral party, agreed now, who may split disputed milestones. */
  arbiter?: string;
  /** Agreement text or a 32-byte hex hash of it. Only the hash goes on-chain. */
  terms: ContentInput;
  milestones: MilestoneParams[];
  /**
   * Seconds the client has to review a submission before the freelancer can claim payment.
   * Omit or pass 0 to disable auto-approval. Maximum 90 days.
   */
  reviewPeriod?: number;
}

export interface MilestoneView {
  index: number;
  title: string;
  amount: string;
  deadline: Date | null;
  status: MilestoneStatusName;
  submission: string | null;
  /** When the current submission was made, or null if nothing was submitted. */
  submittedAt: Date | null;
  disputedBy: string | null;
  /** When the dispute was raised, or null if it never was. */
  disputedAt: Date | null;
  /** Who has approved the current submission. Empty until someone does. */
  approvals: string[];
}

export interface EscrowView {
  /**
   * The escrow number as a bigint. `JSON.stringify` throws on a bigint, so use `idString` when you
   * need to serialise it or put it in a URL.
   */
  id: bigint;
  /** The same number as a string. */
  idString: string;
  client: string;
  freelancer: string;
  arbiter: string | null;
  token: string;
  termsHash: string;
  /** Seconds the client has to review a submission; 0 means no auto-approval. */
  reviewPeriod: number;
  totalAmount: string;
  fundedAmount: string;
  releasedAmount: string;
  refundedAmount: string;
  /** Funds still locked in the contract for this escrow. */
  remainingAmount: string;
  status: EscrowStatusName;
  createdAt: Date;
  /** The last time the freelancer side acted (funding, a submission, or a rejection sent work back). The client's 30-day exit counts from here. */
  lastActivity: Date;
  /** Extra approvers named before funding. Empty for an ordinary escrow. */
  approvers: string[];
  /** Approvals a milestone needs before it is paid; the client counts as one. 1 means the client alone. */
  approvalThreshold: number;
  milestones: MilestoneView[];
}

/** What the network says about a transaction we sent. */
export interface TransactionOutcome {
  /** `NOT_FOUND` means it has not been included yet, or never will be. */
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  txHash: string;
  /** The contract's return value (for example the new escrow id), when it succeeded. */
  returnValue?: unknown;
}

export interface TxResult<T = void> {
  value: T;
  txHash?: string;
  explorerUrl?: string;
}

/**
 * High-level client for the Trevlora escrow contract.
 *
 * ```ts
 * const trevlora = new Trevlora({ contractId, publicKey, signTransaction });
 * const { value: id } = await trevlora.createEscrow({ freelancer, token, terms, milestones });
 * await trevlora.fundEscrow(id);
 * ```
 */
/** How long a list keeps an escrow it has read, in milliseconds. */
export const LIST_CACHE_MS = 15_000;

export class Trevlora {
  readonly network: NetworkConfig;
  readonly contract: EscrowContract;
  /**
   * Used for views. It has no account attached, so reading works for a wallet that does not exist
   * on the network yet (a fresh Testnet account is not funded until Friendbot funds it).
   */
  private readonly reader: EscrowContract;
  readonly contractId: string;
  readonly rpc: rpc.Server;
  private readonly decimalsOverride?: number;
  private readonly decimalsByToken = new Map<string, number>();
  /** Escrows read by `listEscrowsReport`, by id, so repeating a list does not re-read every one. */
  private readonly listCache = new Map<number, { view: EscrowView; at: number }>();
  private readonly publicKey?: string;

  constructor(opts: TrevloraOptions) {
    this.network = opts.network ?? TESTNET;
    this.decimalsOverride = opts.decimals;
    this.publicKey = opts.publicKey;
    this.contractId = opts.contractId;
    this.rpc = new rpc.Server(this.network.rpcUrl, { allowHttp: opts.allowHttp });
    retryOnRateLimit(this.rpc.httpClient as never, { retries: opts.rpcRetries ?? 3 });
    // The same server, so the contract client's reads and sends get the retry too.
    const shared = { server: this.rpc, timeoutInSeconds: opts.timeoutInSeconds, fee: opts.fee };
    this.contract = new EscrowContract({
      ...shared,
      contractId: opts.contractId,
      rpcUrl: this.network.rpcUrl,
      networkPassphrase: this.network.networkPassphrase,
      publicKey: opts.publicKey,
      signTransaction: opts.signTransaction,
      allowHttp: opts.allowHttp,
    });
    this.reader = opts.publicKey
      ? new EscrowContract({
          ...shared,
          contractId: opts.contractId,
          rpcUrl: this.network.rpcUrl,
          networkPassphrase: this.network.networkPassphrase,
          allowHttp: opts.allowHttp,
        })
      : this.contract;
  }

  // ---------------------------------------------------------------- writes

  async createEscrow(p: CreateEscrowParams): Promise<TxResult<bigint>> {
    const client = p.client ?? this.requireAccount();
    validateCreateEscrow(p);
    const decimals = await this.tokenDecimals(p.token);
    const tx = await this.contract.create_escrow({
      client,
      freelancer: p.freelancer,
      token: p.token,
      arbiter: p.arbiter,
      terms_hash: await contentHash(p.terms),
      review_period: BigInt(p.reviewPeriod ?? 0),
      milestones: p.milestones.map((m) => ({
        title: m.title,
        amount: positive(toBaseUnits(m.amount, decimals)),
        deadline: m.deadline === undefined ? 0n : BigInt(toUnixSeconds(m.deadline)),
      })),
    });
    return this.send(tx);
  }

  async fundEscrow(escrowId: bigint | number) {
    this.requireAccount();
    return this.contract.fund_escrow({ escrow_id: BigInt(escrowId) }).then((tx) => this.send(tx));
  }

  /**
   * Record delivery. `delivery` is a link, text or file bytes, and only its hash goes on-chain. A
   * string is always treated as content, even one that looks like a hash; to submit a hash you
   * computed yourself pass `{ hash }`.
   */
  async submitMilestone(escrowId: bigint | number, milestone: number, delivery: ContentInput) {
    this.requireAccount();
    const tx = await this.contract.submit_milestone({
      escrow_id: BigInt(escrowId),
      milestone,
      submission: await contentHash(delivery),
    });
    return this.send(tx);
  }

  /**
   * Approve a submitted milestone; pays the freelancer in the same transaction.
   *
   * `reviewedSubmission` is the milestone's `submission` hash as the client saw it
   * when reviewing. If the freelancer has replaced it since, the contract refuses
   * with `SubmissionMismatch` rather than paying for work the client never saw.
   */
  async approveMilestone(escrowId: bigint | number, milestone: number, reviewedSubmission: string | Uint8Array) {
    this.requireAccount();
    return this.contract
      .approve_milestone({
        escrow_id: BigInt(escrowId),
        milestone,
        expected_submission: parseHash32(reviewedSubmission),
      })
      .then((tx) => this.send(tx));
  }

  /**
   * Name the extra approvers and how many approvals a milestone needs (the client counts as one).
   * Client only, and only before the escrow is funded. `threshold` is between 1 and
   * `approvers.length + 1`; no approvers with threshold 1 is the ordinary single-approver escrow.
   */
  async setApprovers(escrowId: bigint | number, approvers: string[], threshold: number) {
    this.requireAccount();
    return this.contract
      .set_approvers({ escrow_id: BigInt(escrowId), approvers, threshold })
      .then((tx) => this.send(tx));
  }

  /**
   * One of the escrow's extra approvers approves a submitted milestone. It is paid once enough
   * approvals are in (`approvalThreshold`). Pass the submission you reviewed, as for `approveMilestone`.
   */
  async coApproveMilestone(escrowId: bigint | number, milestone: number, reviewedSubmission: string | Uint8Array) {
    const approver = this.requireAccount();
    return this.contract
      .co_approve_milestone({
        escrow_id: BigInt(escrowId),
        milestone,
        approver,
        expected_submission: parseHash32(reviewedSubmission),
      })
      .then((tx) => this.send(tx));
  }

  async rejectSubmission(escrowId: bigint | number, milestone: number) {
    this.requireAccount();
    return this.contract
      .reject_submission({ escrow_id: BigInt(escrowId), milestone })
      .then((tx) => this.send(tx));
  }

  /**
   * Freelancer: claim payment for a submitted milestone once the client's review
   * period has ended without a response. Only works if the escrow has a review period.
   * `submission` is the delivery hash being claimed, as read from the milestone.
   */
  async claimAutoApproval(escrowId: bigint | number, milestone: number, submission: string | Uint8Array) {
    this.requireAccount();
    return this.contract
      .claim_auto_approval({
        escrow_id: BigInt(escrowId),
        milestone,
        expected_submission: parseHash32(submission),
      })
      .then((tx) => this.send(tx));
  }

  async claimRefund(escrowId: bigint | number, milestone: number) {
    this.requireAccount();
    return this.contract
      .claim_refund({ escrow_id: BigInt(escrowId), milestone })
      .then((tx) => this.send(tx));
  }

  /**
   * Client only. Take back a milestone the freelancer never delivered, once the freelancer has done
   * nothing for 30 days (see `canClaimInactiveRefund`). Needs no deadline.
   */
  async claimInactiveRefund(escrowId: bigint | number, milestone: number) {
    this.requireAccount();
    return this.contract
      .claim_inactive_refund({ escrow_id: BigInt(escrowId), milestone })
      .then((tx) => this.send(tx));
  }

  /**
   * End a dispute that is more than 14 days old by splitting the milestone evenly (an odd unit goes
   * to the client). The client, freelancer or arbiter can call it (see `canResolveExpiredDispute`).
   */
  async resolveExpiredDispute(escrowId: bigint | number, milestone: number) {
    return this.contract
      .resolve_expired_dispute({ escrow_id: BigInt(escrowId), milestone, caller: this.requireAccount() })
      .then((tx) => this.send(tx));
  }

  async raiseDispute(escrowId: bigint | number, milestone: number) {
    return this.contract
      .raise_dispute({ escrow_id: BigInt(escrowId), milestone, caller: this.requireAccount() })
      .then((tx) => this.send(tx));
  }

  /** Settle a dispute. `toFreelancer` is a human amount; the rest goes to the client. */
  async resolveDispute(escrowId: bigint | number, milestone: number, toFreelancer: string | number) {
    const decimals = await this.tokenDecimals((await this.getEscrow(escrowId)).token);
    return this.contract
      .resolve_dispute({
        escrow_id: BigInt(escrowId),
        milestone,
        caller: this.requireAccount(),
        to_freelancer: toBaseUnits(toFreelancer, decimals),
      })
      .then((tx) => this.send(tx));
  }

  async cancelEscrow(escrowId: bigint | number) {
    return this.contract
      .cancel_escrow({ escrow_id: BigInt(escrowId), caller: this.requireAccount() })
      .then((tx) => this.send(tx));
  }

  // ----------------------------------------------------------------- reads

  async getEscrow(escrowId: bigint | number): Promise<EscrowView> {
    const tx = await this.reader.get_escrow({ escrow_id: BigInt(escrowId) });
    const res = this.readResult(tx);
    if (res.isErr()) throw this.toError(res.unwrapErr());
    const raw = res.unwrap();
    return this.view(raw, await this.tokenDecimals(raw.token));
  }

  async escrowCount(): Promise<number> {
    return Number(this.readResult(await this.reader.escrow_count()));
  }

  /**
   * List escrows, newest first, optionally only those where `party` is the
   * client, freelancer or arbiter. Reads every escrow through RPC, so it suits
   * small deployments; use an event indexer at scale. An escrow that cannot be
   * read is left out; use `listEscrowsReport` to learn which ones.
   */
  async listEscrows(opts: { party?: string; limit?: number; ids?: number[]; fresh?: boolean } = {}): Promise<EscrowView[]> {
    return (await this.listEscrowsReport(opts)).escrows;
  }

  /**
   * Like `listEscrows`, but also returns the ids that could not be read, so a caller can say the
   * list is incomplete. Throws the first error if every read failed (the network is probably down),
   * rather than returning an empty list that looks like "no escrows".
   */
  async listEscrowsReport(
    opts: { party?: string; limit?: number; ids?: number[]; fresh?: boolean } = {},
  ): Promise<{ escrows: EscrowView[]; skipped: number[] }> {
    // `ids` (from an indexer) means read only those, newest first, without counting or scanning.
    let ids: number[];
    if (opts.ids) ids = [...new Set(opts.ids)].sort((a, b) => b - a);
    else {
      const count = await this.escrowCount();
      ids = Array.from({ length: count }, (_, i) => count - i);
    }
    const escrows: EscrowView[] = [];
    const skipped: number[] = [];
    let firstError: unknown;
    let read = 0;
    const batch = 8;
    for (let i = 0; i < ids.length; i += batch) {
      const chunk = ids.slice(i, i + batch);
      const page = await Promise.allSettled(chunk.map((id) => this.listRead(id, opts.fresh)));
      page.forEach((r, k) => {
        if (r.status === "rejected") {
          skipped.push(chunk[k]);
          firstError ??= r.reason;
          return;
        }
        read++;
        const e = r.value;
        if (!opts.party || [e.client, e.freelancer, e.arbiter, ...(e.approvers ?? [])].includes(opts.party)) escrows.push(e);
      });
      // Stop reading older pages once there are enough.
      if (opts.limit && escrows.length >= opts.limit) {
        return { escrows: escrows.slice(0, opts.limit), skipped };
      }
    }
    if (ids.length > 0 && read === 0) throw firstError;
    return { escrows, skipped };
  }

  /**
   * One escrow for a list. Reads are kept for `LIST_CACHE_MS` by id, and dropped whenever this
   * client sends a transaction, so a list never shows a state older than a few seconds that this
   * client could have changed. `fresh` skips the cache.
   */
  private async listRead(id: number, fresh?: boolean): Promise<EscrowView> {
    const hit = this.listCache.get(id);
    if (!fresh && hit && Date.now() - hit.at < LIST_CACHE_MS) return hit.view;
    const view = await this.getEscrow(id);
    this.listCache.set(id, { view, at: Date.now() });
    return view;
  }

  /** On-chain history of an escrow, oldest first (limited by RPC retention). */
  async getEvents(escrowId: bigint | number, createdAt?: Date): Promise<EscrowEvent[]> {
    const since = createdAt ?? (await this.getEscrow(escrowId)).createdAt;
    return fetchEscrowEvents(this.rpc, this.contractId, BigInt(escrowId), {
      since: Math.floor(since.getTime() / 1000),
    });
  }

  /**
   * Convert raw base units (e.g. from event data) to a decimal string. Pass the escrow's `token`
   * for one that doesn't use 7 decimals; its decimals are known once `getEscrow` has read it.
   */
  format(units: bigint, token?: string): string {
    const known = token ? this.decimalsByToken.get(token) : undefined;
    return fromBaseUnits(units, this.decimalsOverride ?? known ?? STELLAR_DECIMALS);
  }

  /** How many decimals `token` uses, read from the token contract once and then remembered. */
  async tokenDecimals(token: string): Promise<number> {
    if (this.decimalsOverride !== undefined) return this.decimalsOverride;
    const cached = this.decimalsByToken.get(token);
    if (cached !== undefined) return cached;
    let value: number;
    try {
      value = await this.fetchDecimals(token);
    } catch (e) {
      throw new TrevloraError("TokenDecimalsUnreadable", undefined, e);
    }
    this.decimalsByToken.set(token, value);
    return value;
  }

  /** The network read behind `tokenDecimals`. */
  protected fetchDecimals(token: string): Promise<number> {
    return readTokenDecimals(this.rpc, this.network.networkPassphrase, token);
  }

  /**
   * Whether `account` can be paid in `token`. A payout fails if the account doesn't exist or, for
   * USDC, has no authorised trustline, which would leave the money locked until it is fixed. Never
   * throws for an unreachable network: it reports `checked: false` instead.
   */
  async canReceive(account: string, token: string): Promise<RecipientCheck> {
    try {
      return await checkRecipient(this.rpc, this.network, account, token);
    } catch {
      return { canReceive: true, checked: false };
    }
  }

  async isTokenAllowed(token: string): Promise<boolean> {
    return this.readResult(await this.reader.is_token_allowed({ token }));
  }

  // -------------------------------------------------------------- internal

  private requireAccount(): string {
    if (!this.publicKey) throw new Error("Trevlora: connect a wallet (publicKey) first");
    return this.publicKey;
  }

  private docToName?: Map<string, string>;

  /**
   * The simulated result of a call. If the network has archived what the call needs to read, the
   * Stellar SDK throws a generic error telling the developer to set `restore`. Turn that into
   * `EscrowArchived`, which says what to do: call `restoreEscrow`.
   */
  private readResult<T>(tx: { result: T }): T {
    try {
      return tx.result;
    } catch (e) {
      if (isArchivedError(e)) throw new TrevloraError("EscrowArchived", undefined, e);
      throw e;
    }
  }

  /**
   * Bring an archived escrow back. The network archives data nobody has paid to keep alive, and a
   * restore is a transaction the connected account signs and pays a small fee for. It changes
   * nothing about the escrow. Resolves once the data is live again; then repeat what failed.
   * Does nothing if the escrow isn't archived.
   */
  async restoreEscrow(escrowId: bigint | number): Promise<void> {
    this.requireAccount();
    try {
      await this.contract.get_escrow({ escrow_id: BigInt(escrowId) }, { restore: true });
    } catch (e) {
      if (e instanceof TrevloraError) throw e;
      throw classifySendError(e);
    }
  }

  private toError(err: unknown): TrevloraError {
    if (!this.docToName) {
      this.docToName = new Map(
        this.contract.spec.errorCases().map((c) => [c.doc().toString(), c.name().toString()]),
      );
    }
    return toTrevloraError(err, this.docToName);
  }

  /**
   * Look a transaction up until the network has an answer, or `timeoutSeconds` pass. Use it after a
   * `TransactionPending` error, before deciding whether to try again.
   */
  async waitForTransaction(
    txHash: string,
    opts: { timeoutSeconds?: number; pollMs?: number } = {},
  ): Promise<TransactionOutcome> {
    const deadline = Date.now() + (opts.timeoutSeconds ?? 60) * 1000;
    const pollMs = opts.pollMs ?? 2000;
    for (;;) {
      let res: rpc.Api.GetTransactionResponse | undefined;
      try {
        res = await this.rpc.getTransaction(txHash);
      } catch {
        // The network may be briefly unreachable. Keep trying until the deadline.
      }
      if (res && res.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
        if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
          return { status: "SUCCESS", txHash, returnValue: res.returnValue ? scValToNative(res.returnValue) : undefined };
        }
        return { status: "FAILED", txHash };
      }
      if (Date.now() >= deadline) return { status: "NOT_FOUND", txHash };
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  private async send<T>(
    tx: AssembledTransaction<{ isErr(): boolean; unwrap(): T; unwrapErr(): unknown }>,
  ): Promise<TxResult<T>> {
    this.requireAccount();
    // Surface contract errors from simulation before asking the wallet to sign.
    const simulated = this.readResult(tx);
    if (simulated.isErr()) throw this.toError(simulated.unwrapErr());
    let sent;
    try {
      sent = await tx.signAndSend();
    } catch (e) {
      throw classifySendError(e, signedHash(tx));
    }
    const txHash = sent.sendTransactionResponse?.hash;
    // Included in a ledger, but the transaction itself failed (for example it ran out of resources).
    if (sent.getTransactionResponse?.status === "FAILED") {
      throw new TrevloraError("TransactionFailed", "The transaction was included but failed, so nothing changed.", undefined, txHash);
    }
    const result = sent.result;
    if (result.isErr()) throw this.toError(result.unwrapErr());
    this.listCache.clear();
    return {
      value: result.unwrap(),
      txHash,
      explorerUrl: txHash ? explorerTxUrl(this.network, txHash) : undefined,
    };
  }

  private view(e: RawEscrow, decimals: number): EscrowView {
    const fmt = (n: bigint) => fromBaseUnits(n, decimals);
    return {
      id: e.id,
      idString: e.id.toString(),
      client: e.client,
      freelancer: e.freelancer,
      arbiter: e.arbiter ?? null,
      token: e.token,
      termsHash: hex(e.terms_hash),
      reviewPeriod: Number(e.review_period),
      totalAmount: fmt(e.total_amount),
      fundedAmount: fmt(e.funded_amount),
      releasedAmount: fmt(e.released_amount),
      refundedAmount: fmt(e.refunded_amount),
      remainingAmount: fmt(e.funded_amount - e.released_amount - e.refunded_amount),
      status: EscrowStatus[e.status] as EscrowStatusName,
      createdAt: new Date(Number(e.created_at) * 1000),
      lastActivity: new Date(Number(e.last_activity) * 1000),
      approvers: [...e.approvers],
      approvalThreshold: e.approval_threshold,
      milestones: e.milestones.map((m: RawMilestone, index: number) => ({
        index,
        title: m.title,
        amount: fmt(m.amount),
        deadline: m.deadline === 0n ? null : new Date(Number(m.deadline) * 1000),
        status: MilestoneStatus[m.status] as MilestoneStatusName,
        submission: m.submission ? hex(m.submission) : null,
        submittedAt: m.submitted_at === 0n ? null : new Date(Number(m.submitted_at) * 1000),
        disputedBy: m.disputed_by ?? null,
        disputedAt: m.disputed_at === 0n ? null : new Date(Number(m.disputed_at) * 1000),
        approvals: [...m.approvals],
      })),
    };
  }
}

/** A milestone amount must be more than zero; the contract refuses 0 and the wallet should not be asked first. */
function positive(units: bigint): bigint {
  if (units <= 0n) throw new TrevloraError("InvalidAmount");
  return units;
}

/** True for the Stellar SDK's "restore some contract state first" failure. */
export function isArchivedError(e: unknown): boolean {
  return (
    e instanceof AssembledTransaction.Errors.ExpiredState ||
    /restore some contract state/i.test((e as { message?: string } | null)?.message ?? "")
  );
}

/** The hash of the transaction as signed, once signing has succeeded. Before that there is none. */
function signedHash(tx: unknown): string | undefined {
  try {
    const signed = (tx as { signed?: { hash(): Uint8Array } }).signed;
    return signed ? Buffer.from(signed.hash()).toString("hex") : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Decide what a failure from `signAndSend` means. Before the transaction is signed, nothing has been
 * sent: it is either a refusal in the wallet or some other failure. Once it is signed, the only
 * certain "nothing happened" is the network answering that it refused the transaction. Anything else
 * (a timeout, a dropped connection, never seeing it confirmed) leaves the outcome unknown.
 */
export function classifySendError(e: unknown, txHash?: string): TrevloraError {
  const message = errorMessage(e);
  if (txHash) {
    const refused = e instanceof SentTransaction.Errors.SendFailed && !/"status":\s*"DUPLICATE"/.test(message);
    if (refused) return new TrevloraError("NetworkRejected", ERROR_MESSAGES.NetworkRejected, e, txHash);
    return new TrevloraError("TransactionPending", ERROR_MESSAGES.TransactionPending, e, txHash);
  }
  const rejected =
    e instanceof AssembledTransaction.Errors.UserRejected ||
    (e as { code?: unknown } | null)?.code === -4 ||
    /reject|declin|cancel|denied|refus/i.test(message);
  if (rejected) return new TrevloraError("UserRejected", ERROR_MESSAGES.UserRejected, e);
  return new TrevloraError("TransactionFailed", message, e);
}

function toUnixSeconds(d: Date | number): number {
  return d instanceof Date ? Math.floor(d.getTime() / 1000) : d;
}

function hex(b: Buffer | Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Readable text for whatever was thrown. Wallets often reject with a plain object such as
 * `{ code: -4, message: "The user rejected this request." }`, which `String()` turns into
 * "[object Object]".
 */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  if (e && typeof e === "object") {
    const { message, error } = e as { message?: unknown; error?: unknown };
    if (typeof message === "string" && message) return message;
    if (typeof error === "string" && error) return error;
    try {
      const json = JSON.stringify(e);
      if (json && json !== "{}") return json;
    } catch {
      // fall through
    }
  }
  return "Unknown error";
}

export function toTrevloraError(err: unknown, docToName: Map<string, string> = new Map()): TrevloraError {
  const message = (err as { message?: string })?.message;
  // The generated client reports a contract error's doc comment, not its name.
  const name = message && (docToName.get(message) ?? message);
  if (name && name in ERROR_MESSAGES) {
    const code = name as TrevloraErrorCode;
    return new TrevloraError(code, ERROR_MESSAGES[code], err);
  }
  return new TrevloraError("TransactionFailed", message ?? "Unknown contract error", err);
}
