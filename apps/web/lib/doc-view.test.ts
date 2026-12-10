import { describe, expect, it } from "vitest";
import { encryptDocument, generateDocumentKey } from "@trevlora/sdk";
import { deliveryMode, showDocument } from "./doc-view";

describe("showDocument", () => {
  it("shows plain text as it is, key or no key", async () => {
    expect(await showDocument("hello", null, "terms")).toEqual({ state: "plain", text: "hello" });
    expect(await showDocument("hello", generateDocumentKey(), "terms")).toEqual({ state: "plain", text: "hello" });
  });
  it("needs the key for an encrypted document", async () => {
    const key = generateDocumentKey();
    const env = await encryptDocument(key, "terms", "the agreement");
    expect(await showDocument(env, null, "terms")).toEqual({ state: "locked" });
    expect(await showDocument(env, key, "terms")).toEqual({ state: "opened", text: "the agreement" });
  });
  it("reports the wrong key, and a delivery shown as terms", async () => {
    const key = generateDocumentKey();
    const env = await encryptDocument(key, "delivery", "https://example.com/work");
    expect(await showDocument(env, generateDocumentKey(), "delivery")).toMatchObject({ state: "failed", reason: expect.stringMatching(/Wrong key/) });
    expect(await showDocument(env, key, "terms")).toMatchObject({ state: "failed" });
  });
});

describe("deliveryMode", () => {
  it("leaves deliveries alone when the terms are plain text", () => {
    expect(deliveryMode("plain terms", null)).toBe("plain");
    expect(deliveryMode("plain terms", generateDocumentKey())).toBe("plain");
  });
  it("encrypts when the terms are encrypted and there is a key, and waits for a key otherwise", async () => {
    const key = generateDocumentKey();
    const terms = await encryptDocument(key, "terms", "x");
    expect(deliveryMode(terms, key)).toBe("encrypted");
    expect(deliveryMode(terms, null)).toBe("needs-key");
  });
  it("goes by a saved key when no terms are stored yet", () => {
    expect(deliveryMode(null, null)).toBe("plain");
    expect(deliveryMode(undefined, generateDocumentKey())).toBe("encrypted");
  });
});
