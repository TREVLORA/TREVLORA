import { describe, expect, it } from "vitest";
import { CONTRACT_ID, TOKENS, tokenSymbol } from "./config";

describe("TOKENS", () => {
  it("offers USDC and XLM with distinct contract ids", () => {
    expect(TOKENS.map((t) => t.symbol)).toEqual(["USDC", "XLM"]);
    for (const t of TOKENS) expect(t.id).toMatch(/^C[A-Z2-7]{55}$/);
    expect(new Set(TOKENS.map((t) => t.id)).size).toBe(TOKENS.length);
  });
});

describe("tokenSymbol", () => {
  it("names known tokens", () => {
    expect(tokenSymbol(TOKENS[0].id)).toBe("USDC");
    expect(tokenSymbol(TOKENS[1].id)).toBe("XLM");
  });
  it("abbreviates unknown tokens", () => {
    const id = "C" + "A".repeat(54) + "Z";
    expect(tokenSymbol(id)).toBe("CAAA…AAAZ");
  });
});

describe("CONTRACT_ID", () => {
  it("is a contract address", () => {
    expect(CONTRACT_ID).toMatch(/^C[A-Z2-7]{55}$/);
  });
});

import { CONTRACT_ID as CID, deliveryKey, termsKey } from "./config";

describe("local storage keys", () => {
  it("are scoped by contract, escrow and milestone", () => {
    expect(termsKey(7n)).toBe(`trevlora:terms:${CID}:7`);
    expect(termsKey("7")).toBe(termsKey(7n));
    expect(deliveryKey(7n, 2)).toBe(`trevlora:delivery:${CID}:7:2`);
    expect(deliveryKey(7n, 2)).not.toBe(deliveryKey(7n, 3));
    expect(termsKey(7n)).not.toBe(termsKey(8n));
  });
});
