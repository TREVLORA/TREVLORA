import { TrevloraError, type TransactionOutcome } from "@trevlora/sdk";

/**
 * What to do about a transaction that was sent but whose result we did not see. Pure, so the
 * decisions that stop a duplicate escrow or a second payment can be tested without a browser.
 */
export type Settled<T> =
  /** It went through. `value` is the contract's return value, when there is one. */
  | { kind: "confirmed"; value: T; txHash: string }
  /** It was included but failed, so nothing changed. Retrying is safe. */
  | { kind: "failed"; txHash: string }
  /** The network still has no answer. Retrying is NOT safe yet. */
  | { kind: "unconfirmed"; txHash: string };

/** The hash of a transaction whose outcome is unknown, or null when the error is anything else. */
export function pendingHash(e: unknown): string | null {
  return e instanceof TrevloraError && e.code === "TransactionPending" && e.txHash ? e.txHash : null;
}

export function settle<T>(outcome: TransactionOutcome): Settled<T> {
  if (outcome.status === "SUCCESS") return { kind: "confirmed", value: outcome.returnValue as T, txHash: outcome.txHash };
  if (outcome.status === "FAILED") return { kind: "failed", txHash: outcome.txHash };
  return { kind: "unconfirmed", txHash: outcome.txHash };
}

/** Wording for each result of looking a pending transaction up. */
export const PENDING_TEXT = {
  failed: "The transaction was included but failed, so nothing changed. You can try again.",
  unconfirmed:
    "Sent, but the network hasn't confirmed it yet. Check the transaction before trying again, or you may do the same thing twice.",
  blocked: "Your last transaction isn't confirmed yet. Check it first, so the same thing isn't done twice.",
} as const;
