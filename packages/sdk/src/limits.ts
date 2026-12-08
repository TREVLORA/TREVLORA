/**
 * Size limits enforced by the contract and the document service. Checking them in the
 * browser first matters: a milestone title over the limit is rejected before signing, but
 * terms over the service limit would be recorded on-chain and then fail to upload.
 */

/** Longest milestone title the contract accepts, in UTF-8 bytes. Matches `MAX_TITLE_BYTES` in the contract. */
export const MAX_TITLE_BYTES = 128;
/** Longest agreement text the document service stores, in UTF-8 bytes. */
export const MAX_TERMS_BYTES = 50_000;
/** Longest delivery text the document service stores, in UTF-8 bytes. */
export const MAX_DELIVERY_BYTES = 10_000;

/** Length of `text` in UTF-8 bytes, which is what the limits count (not characters). */
export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}
