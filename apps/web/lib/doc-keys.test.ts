import { describe, expect, it } from "vitest";
import { generateDocumentKey } from "@trevlora/sdk";
import { docKeyStorage, forgetDocKey, keyFromFragment, loadDocKey, saveDocKey, shareLink } from "./doc-keys";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe("keyFromFragment", () => {
  const key = generateDocumentKey();
  it("reads the key from a share link's fragment", () => {
    expect(keyFromFragment(`#k=${key}`)).toBe(key);
    expect(keyFromFragment(`#other=1&k=${key}`)).toBe(key);
  });
  it("ignores a missing, malformed or wrong-length key", () => {
    for (const h of ["", "#", "#k=", "#k=short", `#k=${key}x`, "#key=abc", "#k=%E0%A4%A"]) expect(keyFromFragment(h)).toBeNull();
  });
});

describe("shareLink", () => {
  it("puts the key in the fragment, where it is never sent to a server", () => {
    const key = generateDocumentKey();
    const link = shareLink("https://app.example", 12n, key);
    expect(link).toBe(`https://app.example/escrows/12#k=${key}`);
    expect(new URL(link).search).toBe("");
    expect(keyFromFragment(new URL(link).hash)).toBe(key);
  });
});

describe("saved keys", () => {
  it("round-trips, and is kept per escrow", () => {
    const s = store();
    const a = generateDocumentKey();
    expect(saveDocKey(1n, a, s)).toBe(true);
    expect(loadDocKey(1n, s)).toBe(a);
    expect(loadDocKey(2n, s)).toBeNull();
    forgetDocKey(1n, s);
    expect(loadDocKey(1n, s)).toBeNull();
  });
  it("ignores junk in storage and survives a storage that throws", () => {
    const s = store();
    s.setItem(docKeyStorage(1n), "not a key");
    expect(loadDocKey(1n, s)).toBeNull();
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("denied"); } };
    expect(loadDocKey(1n, broken)).toBeNull();
    expect(saveDocKey(1n, generateDocumentKey(), broken)).toBe(false);
    expect(() => forgetDocKey(1n, broken)).not.toThrow();
  });
});
