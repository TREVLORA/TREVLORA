import { describe, expect, it } from "vitest";
import { sha256, toHash32 } from "./hash.js";

const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("sha256", () => {
  it("matches known vectors", async () => {
    expect((await sha256("")).toString("hex")).toBe(EMPTY);
    expect((await sha256("abc")).toString("hex")).toBe(ABC);
  });
  it("hashes strings as UTF-8 and bytes identically", async () => {
    const text = "héllo ✓";
    expect((await sha256(text)).equals(await sha256(new TextEncoder().encode(text)))).toBe(true);
  });
  it("returns 32 bytes", async () => {
    expect((await sha256("x")).length).toBe(32);
  });
});

describe("toHash32", () => {
  it("passes a 64-char hex string through, with or without 0x", async () => {
    expect((await toHash32(ABC)).toString("hex")).toBe(ABC);
    expect((await toHash32("0x" + ABC)).toString("hex")).toBe(ABC);
    expect((await toHash32(ABC.toUpperCase())).toString("hex")).toBe(ABC);
  });
  it("passes 32 bytes through unchanged", async () => {
    const bytes = new Uint8Array(32).fill(7);
    expect([...(await toHash32(bytes))]).toEqual([...bytes]);
  });
  it("hashes anything else", async () => {
    expect((await toHash32("abc")).toString("hex")).toBe(ABC);
    expect((await toHash32(new Uint8Array(31))).length).toBe(32);
    // 63 hex chars is not a hash, so it is treated as content
    expect((await toHash32(ABC.slice(1))).toString("hex")).not.toBe(ABC.slice(1));
  });
});

import { contentHash, parseHash32 } from "./hash.js";

describe("contentHash and parseHash32", () => {
  const hex = "ab".repeat(32);
  it("always hashes a plain string, even one that looks like a hash", async () => {
    expect((await contentHash(hex)).toString("hex")).toBe((await sha256(hex)).toString("hex"));
    expect((await contentHash(hex)).toString("hex")).not.toBe(hex);
  });
  it("always hashes plain bytes, even 32 of them", async () => {
    const bytes = new Uint8Array(32).fill(7);
    expect((await contentHash(bytes)).toString("hex")).toBe((await sha256(bytes)).toString("hex"));
  });
  it("uses a hash as given only when it is marked as one", async () => {
    expect((await contentHash({ hash: hex })).toString("hex")).toBe(hex);
    expect((await contentHash({ hash: new Uint8Array(32).fill(1) })).toString("hex")).toBe("01".repeat(32));
  });
  it("refuses a marked hash of the wrong size", async () => {
    await expect(contentHash({ hash: "abc" })).rejects.toThrow(/64 hex/);
    await expect(contentHash({ hash: new Uint8Array(5) })).rejects.toThrow(/32 bytes/);
  });
  it("parseHash32 takes hex with or without 0x, or 32 bytes, and nothing else", () => {
    expect(parseHash32(hex).toString("hex")).toBe(hex);
    expect(parseHash32("0x" + hex).toString("hex")).toBe(hex);
    expect(() => parseHash32("not a hash")).toThrow();
    expect(() => parseHash32(new Uint8Array(31))).toThrow();
  });
});
