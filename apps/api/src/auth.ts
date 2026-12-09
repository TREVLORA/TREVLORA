import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Keypair, WebAuth } from "@stellar/stellar-sdk";

/**
 * Wallet sign-in using SEP-10 (Stellar Web Authentication): the server issues a
 * challenge transaction, the user's wallet signs it, and the server verifies
 * the signature and returns a short-lived session token.
 */
export interface AuthConfig {
  serverKeypair: Keypair;
  networkPassphrase: string;
  /** Host the challenge is bound to (the API's own host name). */
  homeDomain: string;
  tokenSecret: string;
  /** Session lifetime in seconds. */
  tokenTtl: number;
}

const CHALLENGE_TTL = 300;

export function createChallenge(cfg: AuthConfig, account: string): string {
  return WebAuth.buildChallengeTx(
    cfg.serverKeypair,
    account,
    cfg.homeDomain,
    CHALLENGE_TTL,
    cfg.networkPassphrase,
    cfg.homeDomain,
  );
}

export interface VerifiedChallenge {
  account: string;
  /** Hash of the challenge transaction, the same however many signatures it carries. One use only. */
  challengeId: string;
  /** When the challenge stops being valid, in seconds since the epoch. */
  expiresAt: number;
}

/** Verify a signed challenge. Returns who signed it and which challenge it was, or throws. */
export function verifyChallenge(cfg: AuthConfig, signedChallenge: string): VerifiedChallenge {
  const { clientAccountID, tx } = WebAuth.readChallengeTx(
    signedChallenge,
    cfg.serverKeypair.publicKey(),
    cfg.networkPassphrase,
    cfg.homeDomain,
    cfg.homeDomain,
  );
  // Requires the client's own signature on top of the server's.
  const signers = WebAuth.verifyChallengeTxSigners(
    signedChallenge,
    cfg.serverKeypair.publicKey(),
    cfg.networkPassphrase,
    [clientAccountID],
    cfg.homeDomain,
    cfg.homeDomain,
  );
  if (!signers.includes(clientAccountID)) throw new Error("Challenge is not signed by the account");
  return {
    account: clientAccountID,
    challengeId: tx.hash().toString("hex"),
    expiresAt: Number(tx.timeBounds?.maxTime ?? 0),
  };
}

/** A fresh, unguessable session id. */
export function newSessionId(): string {
  return randomBytes(16).toString("hex");
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** `sid` names the session on the server, which can end it before the token expires. */
export function issueToken(cfg: AuthConfig, account: string, sid: string, now = Date.now()): string {
  const payload = b64(JSON.stringify({ sub: account, sid, exp: Math.floor(now / 1000) + cfg.tokenTtl }));
  return `${payload}.${sign(cfg.tokenSecret, payload)}`;
}

/**
 * Returns the account and session id for a validly signed, unexpired token, otherwise null.
 * It cannot know whether the session was revoked: check that against the database.
 */
export function readToken(cfg: AuthConfig, token: string, now = Date.now()): { account: string; sid: string } | null {
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(sign(cfg.tokenSecret, payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { sub, sid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub: string; sid: string; exp: number };
    return typeof sub === "string" && typeof sid === "string" && sid.length > 0 && exp * 1000 > now ? { account: sub, sid } : null;
  } catch {
    return null;
  }
}

function sign(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}
