import { Buffer } from "buffer";

/** SHA-256 of a string (UTF-8) or bytes, as a 32-byte Buffer. */
export async function sha256(data: string | Uint8Array): Promise<Buffer> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Buffer.from(digest);
}

/**
 * Content to fingerprint, or a fingerprint you already have. A plain string or byte array is
 * always content and is hashed, even if it happens to look like a hash. To pass a hash you
 * computed yourself, say so: `{ hash: "ab12…" }` (64 hex characters) or `{ hash: bytes }` (32 bytes).
 */
export type ContentInput = string | Uint8Array | { hash: string | Uint8Array };

/** A 32-byte hash from 64 hex characters (with or without `0x`) or 32 bytes. Throws on anything else. */
export function parseHash32(input: string | Uint8Array): Buffer {
  if (typeof input === "string") {
    if (!/^(0x)?[0-9a-fA-F]{64}$/.test(input)) throw new TypeError("Expected a hash of 64 hex characters");
    return Buffer.from(input.replace(/^0x/, ""), "hex");
  }
  if (input.length !== 32) throw new TypeError("Expected a hash of 32 bytes");
  return Buffer.from(input);
}

/** The fingerprint that goes on-chain for `input`: hashed if it is content, used as given if it is `{ hash }`. */
export async function contentHash(input: ContentInput): Promise<Buffer> {
  if (typeof input === "object" && !(input instanceof Uint8Array)) return parseHash32(input.hash);
  return sha256(input);
}

/**
 * Accept a 32-byte hash (hex string or bytes) or hash arbitrary content.
 * Ambiguous: a string of exactly 64 hex characters is returned as a hash without hashing it, so
 * content that happens to look like one is recorded as itself. Prefer `contentHash` for content
 * and `parseHash32` for a hash.
 */
export async function toHash32(input: string | Uint8Array): Promise<Buffer> {
  if (typeof input === "string" && /^(0x)?[0-9a-fA-F]{64}$/.test(input)) {
    return Buffer.from(input.replace(/^0x/, ""), "hex");
  }
  if (input instanceof Uint8Array && input.length === 32) return Buffer.from(input);
  return sha256(input);
}
