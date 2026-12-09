import { describe, expect, it } from "vitest";
import { termsFilename } from "./terms-file";

describe("termsFilename", () => {
  it("names the escrow and the start of the fingerprint", () => {
    expect(termsFilename(7n, "ab12cd34ef56".repeat(5))).toBe("trevlora-escrow-7-terms-ab12cd34.txt");
  });
  it("accepts a string id", () => {
    expect(termsFilename("12", "00ff00ff00")).toBe("trevlora-escrow-12-terms-00ff00ff.txt");
  });
});
