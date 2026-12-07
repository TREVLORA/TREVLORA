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
