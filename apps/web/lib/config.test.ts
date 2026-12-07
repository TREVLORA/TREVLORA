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
