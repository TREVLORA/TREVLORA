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
const SID = "0123456789abcdef0123456789abcdef";

describe("session tokens", () => {
  it("round-trip to the account they were issued for", () => {
    const c = cfg();
    expect(readToken(c, issueToken(c, ACCOUNT, SID, NOW), NOW + 1000)).toEqual({ account: ACCOUNT, sid: SID });
  });
  it("are refused when they name no session", () => {
    const c = cfg();
    expect(readToken(c, issueToken(c, ACCOUNT, "", NOW), NOW)).toBeNull();
  });
});

describe("token expiry", () => {
  it("is exclusive at the expiry second", () => {
    const c = cfg({ tokenTtl: 60 });
    const token = issueToken(c, ACCOUNT, SID, NOW);
    expect(readToken(c, token, NOW + 59_999)?.account).toBe(ACCOUNT);
    expect(readToken(c, token, NOW + 60_000)).toBeNull();
    expect(readToken(c, token, NOW + 3_600_000)).toBeNull();
  });
});

describe("token tampering", () => {
  it("rejects a token signed with another secret", () => {
    const token = issueToken(cfg({ tokenSecret: "one" }), ACCOUNT, SID, NOW);
    expect(readToken(cfg({ tokenSecret: "two" }), token, NOW)).toBeNull();
  });
  it("rejects an edited payload", () => {
    const c = cfg();
    const [, sig] = issueToken(c, ACCOUNT, SID, NOW).split(".");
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

describe("SEP-10 challenges", () => {
  const sign = (xdr: string, ...kps: Keypair[]) => {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    kps.forEach((k) => tx.sign(k));
    return tx.toXDR();
  };

  it("authenticate the account that signed", () => {
    const c = cfg();
    const kp = Keypair.random();
    const v = verifyChallenge(c, sign(createChallenge(c, kp.publicKey()), kp));
    expect(v.account).toBe(kp.publicKey());
    expect(v.challengeId).toMatch(/^[0-9a-f]{64}$/);
    expect(v.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });
  it("give the same id however it is signed, and a different one for each challenge", () => {
    const c = cfg();
    const kp = Keypair.random();
    const xdr = createChallenge(c, kp.publicKey());
    const once = verifyChallenge(c, sign(xdr, kp));
    expect(verifyChallenge(c, sign(xdr, kp)).challengeId).toBe(once.challengeId);
    expect(verifyChallenge(c, sign(createChallenge(c, kp.publicKey()), kp)).challengeId).not.toBe(once.challengeId);
  });
  it("reject a challenge signed by someone else", () => {
    const c = cfg();
    const kp = Keypair.random();
    expect(() => verifyChallenge(c, sign(createChallenge(c, kp.publicKey()), Keypair.random()))).toThrow();
  });
  it("reject an unsigned challenge", () => {
    const c = cfg();
    expect(() => verifyChallenge(c, createChallenge(c, ACCOUNT))).toThrow();
  });
  it("reject a challenge issued by a different server or home domain", () => {
    const kp = Keypair.random();
    const issuer = cfg();
    const xdr = sign(createChallenge(issuer, kp.publicKey()), kp);
    expect(() => verifyChallenge(cfg(), xdr)).toThrow(); // different server key
    expect(() => verifyChallenge({ ...issuer, homeDomain: "evil.example.com" }, xdr)).toThrow();
  });
});
