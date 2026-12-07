import { Buffer } from "buffer";

/** SHA-256 of a string (UTF-8) or bytes, as a 32-byte Buffer. */
export async function sha256(data: string | Uint8Array): Promise<Buffer> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Buffer.from(digest);
}

/** Accept a 32-byte hash (hex string or bytes) or hash arbitrary content. */
export async function toHash32(input: string | Uint8Array): Promise<Buffer> {
  if (typeof input === "string" && /^(0x)?[0-9a-fA-F]{64}$/.test(input)) {
    return Buffer.from(input.replace(/^0x/, ""), "hex");
  }
  if (input instanceof Uint8Array && input.length === 32) return Buffer.from(input);
  return sha256(input);
}
