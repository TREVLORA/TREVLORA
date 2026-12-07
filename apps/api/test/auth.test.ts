import { describe, expect, it } from "vitest";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { createChallenge, issueToken, readToken, verifyChallenge, type AuthConfig } from "../src/auth.js";

const cfg = (over: Partial<AuthConfig> = {}): AuthConfig => ({
  serverKeypair: Keypair.random(),
  networkPassphrase: Networks.TESTNET,
  homeDomain: "api.example.com",
  tokenSecret: "a-long-test-secret",
  tokenTtl: 3600,
  ...over,
});
const ACCOUNT = Keypair.random().publicKey();
const NOW = 1_800_000_000_000;

describe("session tokens", () => {
  it("round-trip to the account they were issued for", () => {
    const c = cfg();
    expect(readToken(c, issueToken(c, ACCOUNT, NOW), NOW + 1000)).toBe(ACCOUNT);
  });
});

describe("token expiry", () => {
  it("is exclusive at the expiry second", () => {
    const c = cfg({ tokenTtl: 60 });
    const token = issueToken(c, ACCOUNT, NOW);
    expect(readToken(c, token, NOW + 59_999)).toBe(ACCOUNT);
    expect(readToken(c, token, NOW + 60_000)).toBeNull();
    expect(readToken(c, token, NOW + 3_600_000)).toBeNull();
  });
});

describe("token tampering", () => {
  it("rejects a token signed with another secret", () => {
    const token = issueToken(cfg({ tokenSecret: "one" }), ACCOUNT, NOW);
    expect(readToken(cfg({ tokenSecret: "two" }), token, NOW)).toBeNull();
  });
  it("rejects an edited payload", () => {
    const c = cfg();
    const [, sig] = issueToken(c, ACCOUNT, NOW).split(".");
    const other = Buffer.from(JSON.stringify({ sub: Keypair.random().publicKey(), exp: 9_999_999_999 })).toString("base64url");
    expect(readToken(c, `${other}.${sig}`, NOW)).toBeNull();
  });
  it("rejects malformed tokens", () => {
    const c = cfg();
    for (const bad of ["", "abc", "a.b.c", ".", "a.", ".b", "not.a.token.at.all"]) {
      expect(readToken(c, bad, NOW), bad).toBeNull();
    }
  });
});
