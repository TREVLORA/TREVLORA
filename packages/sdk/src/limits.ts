/**
 * Size limits enforced by the contract and the document service. Checking them in the
 * browser first matters: a milestone title over the limit is rejected before signing, but
 * terms over the service limit would be recorded on-chain and then fail to upload.
 */

/** Longest milestone title the contract accepts, in UTF-8 bytes. Matches `MAX_TITLE_BYTES` in the contract. */
export const MAX_TITLE_BYTES = 128;
/** Most milestones an escrow can have. Matches `MAX_MILESTONES` in the contract. */
export const MAX_MILESTONES = 20;
/** Longest review period the contract accepts, in seconds (90 days). Matches `MAX_REVIEW_PERIOD` in the contract. */
export const MAX_REVIEW_PERIOD_SECONDS = 90 * 24 * 60 * 60;
/** How long a freelancer can be silent before the client may take back an undelivered milestone, in seconds (30 days). Matches `INACTIVITY_PERIOD` in the contract. */
export const INACTIVITY_PERIOD_SECONDS = 30 * 24 * 60 * 60;
/** How long a dispute can stay unresolved before it can be split evenly, in seconds (14 days). Matches `DISPUTE_TIMEOUT` in the contract. */
export const DISPUTE_TIMEOUT_SECONDS = 14 * 24 * 60 * 60;
/** Longest agreement text the document service stores, in UTF-8 bytes. */
export const MAX_TERMS_BYTES = 50_000;
/** Longest delivery text the document service stores, in UTF-8 bytes. */
export const MAX_DELIVERY_BYTES = 10_000;

/** Length of `text` in UTF-8 bytes, which is what the limits count (not characters). */
export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * True if `text` contains a NUL character (U+0000). The document service stores text in
 * PostgreSQL, which cannot hold one, so such text is refused. Checking first matters for terms:
 * their hash would be recorded on-chain and the text could then never be stored.
 */
export function containsNul(text: string): boolean {
  return text.includes("\u0000");
}
