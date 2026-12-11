import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DecryptionError,
  ENVELOPE_PREFIX,
  decryptDocument,
  encryptDocument,
  encryptedSize,
  generateDocumentKey,
  isDocumentKey,
  isEncrypted,
  maxPlaintextBytes,
} from "./crypto.js";
import { sha256 } from "./hash.js";
import { containsNul, utf8Length } from "./limits.js";

describe("base64url without Buffer", () => {
  // The browser's Buffer polyfill has no "base64url" encoding, so the code must not lean on it.
  afterEach(() => vi.restoreAllMocks());
  it("encodes a key the way the standard does, including the - and _ characters", () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, i) => [0xfb, 0xff, 0xfe][i % 3]);
    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(((a: Uint8Array) => (a.set(bytes), a)) as never);
    const key = generateDocumentKey();
    expect(key).toBe(Buffer.from(bytes).toString("base64url"));
    expect(key).toMatch(/[-_]/);
    expect(isDocumentKey(key)).toBe(true);
  });
  it("reports characters outside the alphabet as damage", async () => {
    await expect(decryptDocument(generateDocumentKey(), "terms", `${ENVELOPE_PREFIX}!!!!.!!!!`)).rejects.toThrow(DecryptionError);
  });
});

describe("document keys", () => {
  it("are random, URL safe and recognisable", () => {
    const a = generateDocumentKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isDocumentKey(a)).toBe(true);
    expect(generateDocumentKey()).not.toBe(a);
  });
  it("refuses things that are not keys", () => {
    for (const bad of ["", "short", "x".repeat(43) + "=", "!".repeat(43), "a".repeat(44)]) expect(isDocumentKey(bad)).toBe(false);
  });
});

describe("encryptDocument and decryptDocument", () => {
  it("round-trips text, including non-ASCII", async () => {
    const key = generateDocumentKey();
    for (const text of ["Build the site.", "", "Café ☕ 日本語 🚀", "line one\nline two\n"]) {
      expect(await decryptDocument(key, "terms", await encryptDocument(key, "terms", text))).toBe(text);
    }
  });
  it("makes plain, NUL-free text that does not contain the content", async () => {
    const key = generateDocumentKey();
    const env = await encryptDocument(key, "terms", "SECRET AGREEMENT");
    expect(isEncrypted(env)).toBe(true);
    expect(env.startsWith(ENVELOPE_PREFIX)).toBe(true);
    expect(env).not.toContain("SECRET");
    expect(containsNul(env)).toBe(false);
    expect(env).toMatch(/^[A-Za-z0-9._-]+$/);
  });
  it("gives different output each time, but the same plaintext back", async () => {
    const key = generateDocumentKey();
    const [a, b] = [await encryptDocument(key, "delivery", "same"), await encryptDocument(key, "delivery", "same")];
    expect(a).not.toBe(b);
    expect(await decryptDocument(key, "delivery", a)).toBe(await decryptDocument(key, "delivery", b));
  });
  it("fails for the wrong key", async () => {
    const env = await encryptDocument(generateDocumentKey(), "terms", "hello");
    await expect(decryptDocument(generateDocumentKey(), "terms", env)).rejects.toBeInstanceOf(DecryptionError);
  });
  it("fails when the text was changed", async () => {
    const key = generateDocumentKey();
    const env = await encryptDocument(key, "terms", "hello world");
    const [iv, ct] = env.slice(ENVELOPE_PREFIX.length).split(".");
    const flipped = ct.slice(0, -2) + (ct.slice(-2) === "AA" ? "BB" : "AA");
    await expect(decryptDocument(key, "terms", `${ENVELOPE_PREFIX}${iv}.${flipped}`)).rejects.toThrow(/Wrong key, or the text was changed/);
  });
  it("will not take terms for a delivery or the other way round", async () => {
    const key = generateDocumentKey();
    const terms = await encryptDocument(key, "terms", "the agreement");
    await expect(decryptDocument(key, "delivery", terms)).rejects.toBeInstanceOf(DecryptionError);
  });
  it("explains plain text, damage and a malformed key", async () => {
    const key = generateDocumentKey();
    await expect(decryptDocument(key, "terms", "just text")).rejects.toThrow(/not encrypted/);
    await expect(decryptDocument(key, "terms", `${ENVELOPE_PREFIX}onlyonepart`)).rejects.toThrow(/damaged/);
    await expect(decryptDocument(key, "terms", `${ENVELOPE_PREFIX}AAAA.AAAA`)).rejects.toThrow(/damaged/);
    await expect(decryptDocument(key, "terms", `${ENVELOPE_PREFIX}a.b.c`)).rejects.toThrow(/damaged/);
    const env = await encryptDocument(key, "terms", "x");
    await expect(decryptDocument("nope", "terms", env)).rejects.toThrow(/valid document key/);
    await expect(encryptDocument("nope", "terms", "x")).rejects.toThrow(/valid document key/);
  });
  it("is what gets fingerprinted, so the service can check it like plain text", async () => {
    const env = await encryptDocument(generateDocumentKey(), "terms", "hello");
    expect((await sha256(env)).length).toBe(32);
  });
});

describe("sizes", () => {
  it("predicts the envelope size exactly", async () => {
    const key = generateDocumentKey();
    for (const n of [0, 1, 2, 3, 100, 1000, 9_999]) {
      const env = await encryptDocument(key, "terms", "a".repeat(n));
      expect(utf8Length(env)).toBe(encryptedSize(n));
    }
  });
  it("finds the largest plaintext that fits a limit", () => {
    for (const limit of [200, 10_000, 50_000]) {
      const n = maxPlaintextBytes(limit);
      expect(encryptedSize(n)).toBeLessThanOrEqual(limit);
      expect(encryptedSize(n + 1)).toBeGreaterThan(limit);
    }
    expect(maxPlaintextBytes(5)).toBe(0);
  });
});
