/**
 * Optional end-to-end encryption for an escrow's documents.
 *
 * The terms and each delivery are encrypted in the browser with AES-256-GCM under one key per
 * escrow, and the encrypted text (the "envelope") is what the document service stores. The
 * fingerprint recorded on-chain is the SHA-256 of the envelope, so the service checks it exactly as
 * it checks plain text, and never sees the content. The key never goes to the service. The client
 * hands it to the other parties out of band, for example in a link's `#fragment`, which browsers
 * do not send to servers.
 *
 * GCM authenticates the text as well, so a party who decrypts an envelope knows nobody changed it.
 * Whoever holds the key can read everything in the escrow. Lose the key and the content is gone.
 */

/** Every envelope starts with this, so an encrypted document can be told from plain text. */
export const ENVELOPE_PREFIX = "trvenc1.";

/** What a piece of encrypted content is. Bound into the encryption so one cannot pass for the other. */
export type DocumentKind = "terms" | "delivery";

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

// Not `Buffer`: the browser polyfill for it has no "base64url" encoding, though Node's does, so it
// would pass in tests and throw in the app.
const b64url = (b: Uint8Array) =>
  btoa(Array.from(b, (c) => String.fromCharCode(c)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** A new random document key, as 43 URL-safe characters. */
export function generateDocumentKey(): string {
  return b64url(globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES)));
}

/** True when `key` looks like a key from `generateDocumentKey`. Does not prove it is the right one. */
export function isDocumentKey(key: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(key) && fromB64url(key).length === KEY_BYTES;
}

/** True when `text` is an envelope made by `encryptDocument`. */
export function isEncrypted(text: string): boolean {
  return text.startsWith(ENVELOPE_PREFIX);
}

async function importKey(key: string): Promise<CryptoKey> {
  if (!isDocumentKey(key)) throw new TypeError("That is not a valid document key");
  return globalThis.crypto.subtle.importKey("raw", fromB64url(key) as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const aad = (kind: DocumentKind) => new TextEncoder().encode(`trevlora:v1:${kind}`) as BufferSource;

/** Encrypt `plaintext` for `kind` under `key`. Each call uses a fresh random nonce, so the output differs every time. */
export async function encryptDocument(key: string, kind: DocumentKind, plaintext: string): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad(kind) },
    await importKey(key),
    new TextEncoder().encode(plaintext) as BufferSource,
  );
  return `${ENVELOPE_PREFIX}${b64url(iv)}.${b64url(new Uint8Array(sealed))}`;
}

/** Why an envelope could not be opened. */
export class DecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecryptionError";
  }
}

/**
 * Decrypt an envelope. Throws `DecryptionError` for the wrong key, for text that was changed after
 * it was encrypted, or for something that is not an envelope of this kind.
 */
export async function decryptDocument(key: string, kind: DocumentKind, envelope: string): Promise<string> {
  if (!isEncrypted(envelope)) throw new DecryptionError("This text is not encrypted");
  const [ivPart, ctPart, ...rest] = envelope.slice(ENVELOPE_PREFIX.length).split(".");
  if (!ivPart || !ctPart || rest.length) throw new DecryptionError("This encrypted text is damaged");
  let iv: Uint8Array;
  let ciphertext: Uint8Array;
  try {
    iv = fromB64url(ivPart);
    ciphertext = fromB64url(ctPart);
  } catch {
    throw new DecryptionError("This encrypted text is damaged");
  }
  if (iv.length !== IV_BYTES) throw new DecryptionError("This encrypted text is damaged");
  try {
    const opened = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad(kind) },
      await importKey(key),
      ciphertext as BufferSource,
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(opened);
  } catch (e) {
    if (e instanceof TypeError && /valid document key/.test(e.message)) throw new DecryptionError(e.message);
    throw new DecryptionError("Wrong key, or the text was changed after it was encrypted");
  }
}

/** Bytes an envelope takes for `plaintextBytes` of content. The service's size limits apply to this. */
export function encryptedSize(plaintextBytes: number): number {
  return ENVELOPE_PREFIX.length + Math.ceil((IV_BYTES * 4) / 3) + 1 + Math.ceil(((plaintextBytes + TAG_BYTES) * 4) / 3);
}

/** The most plaintext bytes that still fit in an envelope of at most `limit` bytes. */
export function maxPlaintextBytes(limit: number): number {
  let n = Math.max(0, Math.floor(((limit - ENVELOPE_PREFIX.length - Math.ceil((IV_BYTES * 4) / 3) - 1) * 3) / 4) - TAG_BYTES);
  while (n > 0 && encryptedSize(n) > limit) n--;
  return n;
}
