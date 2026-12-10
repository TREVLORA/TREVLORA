import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, TransactionBuilder, Networks } from "@stellar/stellar-sdk";
import { encryptDocument, generateDocumentKey, sha256, type EscrowView } from "@trevlora/sdk";
import { createApp, MAX_BODY_BYTES, MAX_DELIVERY_BYTES, MAX_TERMS_BYTES } from "../src/app.js";
import { issueToken, readToken, type AuthConfig } from "../src/auth.js";
import { openDb, type Db } from "../src/db.js";
import { ChainUnavailableError, type ChainReader } from "../src/chain.js";

const CONTRACT = "CCBBEKVYOWP3Y2ZG4PKPCNJV2TA25ZXHPAUJBDBOSPQ64XG35WLLYSC6";
const hex = async (s: string) => (await sha256(s)).toString("hex");

const client = Keypair.random();
const freelancer = Keypair.random();
const arbiter = Keypair.random();
const stranger = Keypair.random();

const TERMS = "Build a website. Three milestones.";
const DELIVERY = "https://example.com/design-v1";

let escrow: EscrowView;
const chain: ChainReader = { getEscrow: async (id) => (id === 1n ? escrow : null) };

const auth: AuthConfig = {
  serverKeypair: Keypair.random(),
  networkPassphrase: Networks.TESTNET,
  homeDomain: "api.test",
  tokenSecret: "test-secret",
  tokenTtl: 3600,
};

async function makeEscrow(): Promise<EscrowView> {
  return {
    id: 1n,
    idString: "1",
    client: client.publicKey(),
    freelancer: freelancer.publicKey(),
    arbiter: arbiter.publicKey(),
    token: "C",
    termsHash: await hex(TERMS),
    reviewPeriod: 0,
    totalAmount: "300",
    fundedAmount: "300",
    releasedAmount: "0",
    refundedAmount: "0",
    remainingAmount: "300",
    status: "Funded",
    createdAt: new Date(),
    lastActivity: new Date(), approvers: [], approvalThreshold: 1,
    milestones: [
      { index: 0, title: "Design", amount: "100", deadline: null, status: "Submitted", submission: await hex(DELIVERY), submittedAt: new Date(), disputedBy: null, disputedAt: null, approvals: [] },
      { index: 1, title: "Build", amount: "200", deadline: null, status: "Pending", submission: null, submittedAt: null, disputedBy: null, disputedAt: null, approvals: [] },
    ],
  };
}

let app: ReturnType<typeof createApp>;
let db: Db;
beforeAll(async () => {
  db = await openDb(); // one in-process Postgres for the whole file
});
afterAll(() => db.close());
beforeEach(async () => {
  escrow = await makeEscrow();
  await db.query("TRUNCATE documents, sessions, used_challenges");
  app = createApp({ db, chain, auth, contractId: CONTRACT, allowedOrigins: ["http://localhost:3000"] });
});

/** Full SEP-10 flow: challenge, wallet signs, exchange for a token. */
async function login(kp: Keypair): Promise<string> {
  const ch = await app.request(`/auth/challenge?account=${kp.publicKey()}`);
  expect(ch.status).toBe(200);
  const { transaction } = (await ch.json()) as { transaction: string };
  const tx = TransactionBuilder.fromXDR(transaction, Networks.TESTNET);
  tx.sign(kp);
  const res = await app.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction: tx.toXDR() }), headers: { "Content-Type": "application/json" } });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

const call = (path: string, token: string | null, method = "GET", body?: unknown) =>
  app.request(path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("sign-in (SEP-10)", () => {
  it("issues a token to an account that signs its challenge", async () => {
    expect(await login(client)).toMatch(/\./);
  });

  it("rejects a challenge that was not signed by the account", async () => {
    const ch = await app.request(`/auth/challenge?account=${client.publicKey()}`);
    const { transaction } = (await ch.json()) as { transaction: string };
    const tx = TransactionBuilder.fromXDR(transaction, Networks.TESTNET);
    tx.sign(stranger); // wrong key
    const res = await app.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction: tx.toXDR() }) });
    expect(res.status).toBe(401);
  });

  it("rejects the unsigned server challenge", async () => {
    const ch = await app.request(`/auth/challenge?account=${client.publicKey()}`);
    const { transaction } = (await ch.json()) as { transaction: string };
    const res = await app.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction }) });
    expect(res.status).toBe(401);
  });

  it("rejects bad accounts and missing bodies", async () => {
    expect((await app.request("/auth/challenge?account=nope")).status).toBe(400);
    expect((await app.request("/auth/token", { method: "POST", body: "{}" })).status).toBe(400);
  });

  it("tokens expire and can't be forged", () => {
    const t = issueToken(auth, client.publicKey(), "sid1", 0);
    expect(readToken(auth, t, 1000)).toEqual({ account: client.publicKey(), sid: "sid1" });
    expect(readToken(auth, t, 3_601_000)).toBeNull();
    expect(readToken(auth, t.slice(0, -2) + "xx", 1000)).toBeNull();
    expect(readToken({ ...auth, tokenSecret: "other" }, t, 1000)).toBeNull();
    expect(readToken(auth, "garbage")).toBeNull();
  });
});

describe("terms", () => {
  it("client uploads terms matching the on-chain hash; both parties can read them", async () => {
    const c = await login(client);
    const up = await call("/escrows/1/terms", c, "PUT", { content: TERMS });
    expect(up.status).toBe(200);

    for (const kp of [client, freelancer, arbiter]) {
      const res = await call("/escrows/1/documents", await login(kp));
      const body = (await res.json()) as { terms: { content: string } | null };
      expect(body.terms?.content).toBe(TERMS);
    }
  });

  it("rejects terms that don't match the on-chain fingerprint", async () => {
    const res = await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS + " (edited)" });
    expect(res.status).toBe(422);
    const docs = (await (await call("/escrows/1/documents", await login(client))).json()) as { terms: unknown };
    expect(docs.terms).toBeNull();
  });

  it("lets the freelancer and the arbiter upload the terms too, and everyone can then read them", async () => {
    for (const kp of [freelancer, arbiter]) {
      await db.query("DELETE FROM documents", []);
      expect((await call("/escrows/1/terms", await login(kp), "PUT", { content: TERMS })).status).toBe(200);
      const docs = (await (await call("/escrows/1/documents", await login(client))).json()) as { terms: { content: string } | null };
      expect(docs.terms?.content).toBe(TERMS);
    }
  });

  it("still checks the hash for every role", async () => {
    for (const kp of [client, freelancer, arbiter]) {
      expect((await call("/escrows/1/terms", await login(kp), "PUT", { content: TERMS + " (edited)" })).status).toBe(422);
    }
    const docs = (await (await call("/escrows/1/documents", await login(client))).json()) as { terms: unknown };
    expect(docs.terms).toBeNull();
  });

  it("still refuses someone who is not a party", async () => {
    const outsider = Keypair.random();
    expect((await call("/escrows/1/terms", await login(outsider), "PUT", { content: TERMS })).status).toBe(403);
  });

  it("is idempotent", async () => {
    const c = await login(client);
    expect((await call("/escrows/1/terms", c, "PUT", { content: TERMS })).status).toBe(200);
    expect((await call("/escrows/1/terms", c, "PUT", { content: TERMS })).status).toBe(200);
  });
});

describe("deliveries", () => {
  it("freelancer uploads a delivery that matches the on-chain submission", async () => {
    const f = await login(freelancer);
    expect((await call("/escrows/1/milestones/0/delivery", f, "PUT", { content: DELIVERY })).status).toBe(200);
    const docs = (await (await call("/escrows/1/documents", await login(client))).json()) as {
      deliveries: { milestone: number; content: string; current: boolean }[];
    };
    expect(docs.deliveries).toEqual([expect.objectContaining({ milestone: 0, content: DELIVERY, current: true })]);
  });

  it("rejects a delivery that isn't the on-chain submission", async () => {
    const f = await login(freelancer);
    expect((await call("/escrows/1/milestones/0/delivery", f, "PUT", { content: "https://evil.example" })).status).toBe(422);
    // Milestone 1 has nothing submitted yet.
    expect((await call("/escrows/1/milestones/1/delivery", f, "PUT", { content: DELIVERY })).status).toBe(422);
  });

  it("keeps earlier deliveries, flagging only the current one", async () => {
    const f = await login(freelancer);
    await call("/escrows/1/milestones/0/delivery", f, "PUT", { content: DELIVERY });
    // Freelancer resubmits on-chain after a rejection.
    const v2 = "https://example.com/design-v2";
    escrow.milestones[0].submission = await hex(v2);
    await call("/escrows/1/milestones/0/delivery", f, "PUT", { content: v2 });
    const docs = (await (await call("/escrows/1/documents", f)).json()) as { deliveries: { content: string; current: boolean }[] };
    expect(docs.deliveries.map((d) => [d.content, d.current])).toEqual([
      [DELIVERY, false],
      [v2, true],
    ]);
  });

  it("only the freelancer may upload deliveries", async () => {
    for (const kp of [client, arbiter]) {
      expect((await call("/escrows/1/milestones/0/delivery", await login(kp), "PUT", { content: DELIVERY })).status).toBe(403);
    }
  });

  it("validates the milestone index and content", async () => {
    const f = await login(freelancer);
    expect((await call("/escrows/1/milestones/9/delivery", f, "PUT", { content: DELIVERY })).status).toBe(404);
    expect((await call("/escrows/1/milestones/x/delivery", f, "PUT", { content: DELIVERY })).status).toBe(404);
    expect((await call("/escrows/1/milestones/0/delivery", f, "PUT", {})).status).toBe(400);
    expect((await call("/escrows/1/milestones/0/delivery", f, "PUT", { content: "x".repeat(MAX_DELIVERY_BYTES + 1) })).status).toBe(413);
  });
});

describe("access control", () => {
  it("requires sign-in", async () => {
    expect((await call("/escrows/1/documents", null)).status).toBe(401);
    expect((await call("/escrows/1/documents", "bad.token")).status).toBe(401);
    expect((await call("/escrows/1/terms", null, "PUT", { content: TERMS })).status).toBe(401);
  });

  it("hides documents from non-parties", async () => {
    await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS });
    expect((await call("/escrows/1/documents", await login(stranger))).status).toBe(403);
  });

  it("handles unknown and malformed escrow ids", async () => {
    const c = await login(client);
    expect((await call("/escrows/2/documents", c)).status).toBe(404);
    for (const bad of ["0", "abc", "-1", "01", "1e3"]) {
      expect((await call(`/escrows/${bad}/documents`, c)).status).toBe(400);
    }
  });

  it("doesn't leak documents across escrows or contracts", async () => {
    await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS });
    // Same database, different contract id: nothing visible, even for the same escrow number.
    const other = createApp({ db, chain, auth, contractId: "COTHER", allowedOrigins: [] });
    const ch = await other.request(`/auth/challenge?account=${client.publicKey()}`);
    const tx = TransactionBuilder.fromXDR(((await ch.json()) as { transaction: string }).transaction, Networks.TESTNET);
    tx.sign(client);
    const tok = ((await (await other.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction: tx.toXDR() }) })).json()) as { token: string }).token;
    const docs = (await (await other.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${tok}` } })).json()) as { terms: unknown };
    expect(docs.terms).toBeNull();
  });

  it("only allows configured CORS origins", async () => {
    const ok = await app.request("/health", { headers: { Origin: "http://localhost:3000" } });
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    const bad = await app.request("/health", { headers: { Origin: "http://evil.example" } });
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("rate limiting", () => {
  it("limits sign-in attempts per IP and says when to retry", async () => {
    app = createApp({
      db, chain, auth, contractId: CONTRACT, allowedOrigins: [],
      authLimit: { limit: 2, windowMs: 60_000 }, trustProxy: true,
    });
    const from = (ip: string) => app.request(`/auth/challenge?account=${client.publicKey()}`, { headers: { "X-Forwarded-For": ip } });
    expect((await from("1.1.1.1")).status).toBe(200);
    expect((await from("1.1.1.1")).status).toBe(200);
    const limited = await from("1.1.1.1");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect((await from("2.2.2.2")).status).toBe(200); // another address is unaffected
  });

  it("limits uploads per wallet, not per IP", async () => {
    app = createApp({
      db, chain, auth, contractId: CONTRACT, allowedOrigins: [],
      uploadLimit: { limit: 2, windowMs: 60_000 }, authLimit: { limit: 0, windowMs: 1000 },
    });
    const clientToken = await login(client);
    const freelancerToken = await login(freelancer);
    const put = (t: string) => call("/escrows/1/terms", t, "PUT", { content: TERMS });
    expect((await put(clientToken)).status).toBe(200);
    expect((await put(clientToken)).status).toBe(200);
    expect((await put(clientToken)).status).toBe(429);
    // The freelancer is a different wallet, so it is not throttled.
    expect((await put(freelancerToken)).status).toBe(200);
  });
});

describe("reading documents under load", () => {
  const tokenFor = async (kp: Keypair) => login(kp);

  it("limits reads per wallet and says when to retry", async () => {
    app = createApp({ db, chain, auth, contractId: CONTRACT, allowedOrigins: [], readLimit: { limit: 2, windowMs: 60_000 } });
    const token = await tokenFor(client);
    const get = () => app.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${token}` } });
    expect((await get()).status).toBe(200);
    expect((await get()).status).toBe(200);
    const limited = await get();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("limits reads per IP across different wallets", async () => {
    app = createApp({ db, chain, auth, contractId: CONTRACT, allowedOrigins: [], readIpLimit: { limit: 2, windowMs: 60_000 } });
    const a = await tokenFor(client);
    const b = await tokenFor(freelancer);
    const get = (t: string) => app.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${t}` } });
    expect((await get(a)).status).toBe(200);
    expect((await get(b)).status).toBe(200);
    expect((await get(a)).status).toBe(429);
  });

  it("reads the chain once for many rapid document requests", async () => {
    let calls = 0;
    const counting: ChainReader = { getEscrow: async (id) => { calls++; return id === 1n ? escrow : null; } };
    app = createApp({ db, chain: counting, auth, contractId: CONTRACT, allowedOrigins: [], readLimit: { limit: 0, windowMs: 60_000 }, readIpLimit: { limit: 0, windowMs: 60_000 } });
    const token = await tokenFor(client);
    await Promise.all(Array.from({ length: 20 }, () => app.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${token}` } })));
    expect(calls).toBe(1);
  });

  it("accepts a delivery submitted on-chain a moment after the page was read", async () => {
    // The page read the escrow (and it was cached) before the freelancer submitted this delivery.
    const later = "https://example.com/design-v2";
    let current = escrow;
    app = createApp({ db, chain: { getEscrow: async () => current }, auth, contractId: CONTRACT, allowedOrigins: [] });
    const token = await tokenFor(freelancer);
    const asFreelancer = (path: string, init?: RequestInit) => app.request(path, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    expect((await asFreelancer("/escrows/1/documents")).status).toBe(200); // caches the old state
    current = { ...escrow, milestones: [{ ...escrow.milestones[0]!, submission: await hex(later) }, escrow.milestones[1]!] };
    const res = await asFreelancer("/escrows/1/milestones/0/delivery", { method: "PUT", body: JSON.stringify({ content: later }) });
    expect(res.status).toBe(200);
  });
});

describe("fallbacks", () => {
  it("describes itself at the root", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { contractId: string; endpoints: { path: string }[] };
    expect(body.contractId).toBe(CONTRACT);
    expect(body.endpoints.map((e) => e.path)).toContain("/health");
  });

  it("sends basic security headers", async () => {
    const res = await app.request("/health");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBeTruthy();
    expect(res.headers.get("Strict-Transport-Security")).toBeTruthy();
  });

  it("hides internal errors behind a generic 500", async () => {
    const broken: ChainReader = { getEscrow: async () => { throw new Error("rpc password=hunter2"); } };
    const a = createApp({ db, chain: broken, auth, contractId: CONTRACT, allowedOrigins: [] });
    const token = await (async () => {
      const ch = await a.request(`/auth/challenge?account=${client.publicKey()}`);
      const tx = TransactionBuilder.fromXDR(((await ch.json()) as { transaction: string }).transaction, Networks.TESTNET);
      tx.sign(client);
      const res = await a.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction: tx.toXDR() }) });
      return ((await res.json()) as { token: string }).token;
    })();
    const res = await a.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal error" });
  });

  it("answers unknown routes with JSON 404", async () => {
    const res = await app.request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });
});

describe("single-use challenges and revocable sessions", () => {
  const signedChallenge = async (kp: Keypair) => {
    const ch = await app.request(`/auth/challenge?account=${kp.publicKey()}`);
    const { transaction } = (await ch.json()) as { transaction: string };
    const tx = TransactionBuilder.fromXDR(transaction, Networks.TESTNET);
    tx.sign(kp);
    return tx.toXDR();
  };
  const exchange = (transaction: string) =>
    app.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction }), headers: { "Content-Type": "application/json" } });

  it("accepts a signed challenge once, and refuses a replay", async () => {
    const signed = await signedChallenge(client);
    const first = await exchange(signed);
    expect(first.status).toBe(200);
    const replay = await exchange(signed);
    expect(replay.status).toBe(401);
    expect(((await replay.json()) as { error: string }).error).toMatch(/already used/);
  });

  it("still lets the same wallet sign in again with a new challenge", async () => {
    expect((await exchange(await signedChallenge(client))).status).toBe(200);
    expect((await exchange(await signedChallenge(client))).status).toBe(200);
  });

  it("logout ends that session only", async () => {
    const a = await login(client);
    const b = await login(client);
    expect((await call("/escrows/1/documents", a)).status).toBe(200);
    expect((await call("/auth/logout", a, "POST")).status).toBe(200);
    expect((await call("/escrows/1/documents", a)).status).toBe(401);
    expect((await call("/escrows/1/documents", b)).status).toBe(200);
    expect((await call("/auth/logout", a, "POST")).status).toBe(401); // already ended
  });

  it("logout-all ends every session of the account, and no one else's", async () => {
    const a = await login(client);
    const b = await login(client);
    const other = await login(freelancer);
    const res = await call("/auth/logout-all", a, "POST");
    expect(((await res.json()) as { ended: number }).ended).toBe(2);
    expect((await call("/escrows/1/documents", a)).status).toBe(401);
    expect((await call("/escrows/1/documents", b)).status).toBe(401);
    expect((await call("/escrows/1/documents", other)).status).toBe(200);
  });

  it("refuses a correctly signed token whose session does not exist", async () => {
    const forged = issueToken(auth, client.publicKey(), "nosuchsession");
    expect((await call("/escrows/1/documents", forged)).status).toBe(401);
  });

  it("does not let a token act as another account's session", async () => {
    const real = await login(client);
    const sid = readToken(auth, real)!.sid;
    const stolen = issueToken(auth, freelancer.publicKey(), sid);
    expect((await call("/escrows/1/documents", stolen)).status).toBe(401);
  });
});

describe("deleting your own documents", () => {
  it("removes what the caller uploaded, and nobody else's", async () => {
    await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS });
    await call("/escrows/1/milestones/0/delivery", await login(freelancer), "PUT", { content: DELIVERY });

    const res = await call("/escrows/1/documents", await login(freelancer), "DELETE");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deleted: 1 });

    const docs = (await (await call("/escrows/1/documents", await login(client))).json()) as { terms: unknown; deliveries: unknown[] };
    expect(docs.deliveries).toEqual([]);
    expect(docs.terms).not.toBeNull(); // the client's terms are untouched
  });

  it("can be repeated, and the text can be uploaded again afterwards", async () => {
    const c = await login(client);
    await call("/escrows/1/terms", c, "PUT", { content: TERMS });
    expect(((await (await call("/escrows/1/documents", c, "DELETE")).json()) as { deleted: number }).deleted).toBe(1);
    expect(((await (await call("/escrows/1/documents", c, "DELETE")).json()) as { deleted: number }).deleted).toBe(0);
    expect((await call("/escrows/1/terms", c, "PUT", { content: TERMS })).status).toBe(200);
  });

  it("needs a session, and a valid escrow number", async () => {
    expect((await call("/escrows/1/documents", null, "DELETE")).status).toBe(401);
    expect((await call("/escrows/abc/documents", await login(client), "DELETE")).status).toBe(400);
  });

  it("works even when the chain can't be read", async () => {
    const c = await login(client);
    await call("/escrows/1/terms", c, "PUT", { content: TERMS });
    const down = createApp({ db, chain: { getEscrow: async () => { throw new Error("rpc down"); } }, auth, contractId: CONTRACT, allowedOrigins: [] });
    const res = await down.request("/escrows/1/documents", { method: "DELETE", headers: { Authorization: `Bearer ${c}` } });
    expect(res.status).toBe(200);
  });
});

describe("caching and NUL characters", () => {
  it("marks sign-in and document responses no-store, including errors", async () => {
    const token = await login(client);
    const ok = await call("/escrows/1/documents", token);
    expect(ok.headers.get("Cache-Control")).toBe("no-store");
    const challenge = await app.request(`/auth/challenge?account=${client.publicKey()}`);
    expect(challenge.headers.get("Cache-Control")).toBe("no-store");
    const denied = await call("/escrows/1/documents", null);
    expect(denied.status).toBe(401);
    expect(denied.headers.get("Cache-Control")).toBe("no-store");
    const missing = await call("/escrows/99/documents", token);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuses terms and deliveries containing a NUL character with 422, not 500", async () => {
    expect((await call("/escrows/1/terms", await login(client), "PUT", { content: "a\u0000b" })).status).toBe(422);
    expect((await call("/escrows/1/milestones/0/delivery", await login(freelancer), "PUT", { content: "a\u0000b" })).status).toBe(422);
  });
});

describe("readiness and upstream timeouts", () => {
  const signIn = async (a: ReturnType<typeof createApp>) => {
    const ch = await a.request(`/auth/challenge?account=${client.publicKey()}`);
    const tx = TransactionBuilder.fromXDR(((await ch.json()) as { transaction: string }).transaction, Networks.TESTNET);
    tx.sign(client);
    const res = await a.request("/auth/token", { method: "POST", body: JSON.stringify({ transaction: tx.toXDR() }) });
    return ((await res.json()) as { token: string }).token;
  };
  const make = (over: Partial<ChainReader>, database: Db = db) =>
    createApp({ db: database, chain: { ...chain, ...over }, auth, contractId: CONTRACT, allowedOrigins: [] });

  it("is ready when the database and the RPC node answer", async () => {
    const res = await make({ ping: async () => {} }).request("/ready");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, database: true, rpc: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("is not ready, with Retry-After, when the RPC node is down", async () => {
    const res = await make({ ping: async () => { throw new Error("down"); } }).request("/ready");
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(await res.json()).toEqual({ ok: false, database: true, rpc: false });
  });

  it("is not ready when the database is down", async () => {
    const broken: Db = { query: async () => { throw new Error("gone"); }, exec: async () => {}, close: async () => {} };
    const res = await make({ ping: async () => {} }, broken).request("/ready");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, database: false, rpc: true });
  });

  it("does not wait forever for a check", async () => {
    const a = createApp({ db, chain: { ...chain, ping: () => new Promise(() => {}) }, auth, contractId: CONTRACT, allowedOrigins: [], readyTimeoutMs: 20 });
    const res = await a.request("/ready");
    expect(res.status).toBe(503);
    expect(((await res.json()) as { rpc: boolean }).rpc).toBe(false);
  });

  it("reuses a readiness answer for a few seconds", async () => {
    const ping = vi.fn(async () => {});
    const a = make({ ping });
    await a.request("/ready");
    await a.request("/ready");
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it("answers 409, not 500, when the escrow's data is archived on the network", async () => {
    const a = make({ getEscrow: async () => { throw Object.assign(new Error("archived"), { code: "EscrowArchived" }); } });
    const token = await signIn(a);
    const res = await a.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/restore/i);
  });

  it("answers 503 with Retry-After, not 500, when the RPC node times out", async () => {
    const a = make({ getEscrow: async () => { throw new ChainUnavailableError("The Stellar RPC node", 8000); } });
    const token = await signIn(a);
    const res = await a.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBeTruthy();
  });
});

describe("upload limits", () => {
  it("rejects terms over the size limit", async () => {
    const c = await login(client);
    expect((await call("/escrows/1/terms", c, "PUT", { content: "x".repeat(MAX_TERMS_BYTES + 1) })).status).toBe(413);
  });

  it("refuses a huge body before reading it", async () => {
    const c = await login(client);
    const body = JSON.stringify({ content: "x".repeat(MAX_BODY_BYTES) });
    const res = await app.request("/escrows/1/terms", {
      method: "PUT",
      headers: { Authorization: `Bearer ${c}`, "Content-Type": "application/json", "Content-Length": String(body.length) },
      body,
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Request body is too large" });
  });

  it("measures size in bytes, not characters", async () => {
    const c = await login(client);
    // 'é' is two bytes, so this is about 1.5x the limit in bytes but under it in characters.
    const content = "é".repeat(Math.floor(MAX_TERMS_BYTES * 0.75));
    expect(content.length).toBeLessThan(MAX_TERMS_BYTES);
    expect((await call("/escrows/1/terms", c, "PUT", { content })).status).toBe(413);
  });

  it("accepts content exactly at the limit as far as size goes", async () => {
    const c = await login(client);
    const res = await call("/escrows/1/terms", c, "PUT", { content: "x".repeat(MAX_TERMS_BYTES) });
    expect(res.status).toBe(422); // too big would be 413; this only fails the on-chain hash check
  });
});

describe("malformed upload bodies", () => {
  it.each([
    ["missing content", {}],
    ["empty content", { content: "" }],
    ["numeric content", { content: 5 }],
    ["null content", { content: null }],
    ["array content", { content: ["a"] }],
  ])("returns 400 for %s", async (_name, body) => {
    const c = await login(client);
    expect((await call("/escrows/1/terms", c, "PUT", body)).status).toBe(400);
  });

  it("returns 400 when the body is not JSON", async () => {
    const c = await login(client);
    const res = await app.request("/escrows/1/terms", { method: "PUT", headers: { Authorization: `Bearer ${c}` }, body: "not json" });
    expect(res.status).toBe(400);
  });
});

describe("the arbiter", () => {
  it("can read documents and the terms, but cannot upload a delivery", async () => {
    await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS });
    const a = await login(arbiter);
    const docs = (await (await call("/escrows/1/documents", a)).json()) as { terms: { content: string } };
    expect(docs.terms.content).toBe(TERMS);
    expect((await call("/escrows/1/milestones/0/delivery", a, "PUT", { content: DELIVERY })).status).toBe(403);
  });
});

describe("an extra approver", () => {
  it("can read the documents and the terms, but cannot upload a delivery", async () => {
    const approver = Keypair.random();
    escrow.approvers = [approver.publicKey()];
    await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS });
    const a = await login(approver);
    const docs = (await (await call("/escrows/1/documents", a)).json()) as { terms: { content: string } };
    expect(docs.terms.content).toBe(TERMS);
    expect((await call("/escrows/1/milestones/0/delivery", a, "PUT", { content: DELIVERY })).status).toBe(403);
  });
  it("is not let in when the escrow does not name them", async () => {
    const stranger = Keypair.random();
    expect((await call("/escrows/1/documents", await login(stranger))).status).toBe(403);
  });
});

describe("end-to-end encrypted documents", () => {
  it("stores and returns the encrypted text as it is, checking its fingerprint like any text", async () => {
    const key = generateDocumentKey();
    const terms = await encryptDocument(key, "terms", TERMS);
    escrow.termsHash = await hex(terms);
    const up = await call("/escrows/1/terms", await login(client), "PUT", { content: terms });
    expect(up.status).toBe(200);
    const docs = (await (await call("/escrows/1/documents", await login(freelancer))).json()) as { terms: { content: string } };
    expect(docs.terms.content).toBe(terms);
    expect(docs.terms.content).not.toContain("Build");
  });
  it("still refuses encrypted text that is not the one the escrow's fingerprint was made from", async () => {
    const key = generateDocumentKey();
    escrow.termsHash = await hex(await encryptDocument(key, "terms", TERMS));
    // A fresh encryption of the same words has a new nonce, so it is different text with a different hash.
    const other = await encryptDocument(key, "terms", TERMS);
    expect((await call("/escrows/1/terms", await login(client), "PUT", { content: other })).status).toBe(422);
  });
  it("accepts an encrypted delivery that matches the submission on-chain", async () => {
    const delivery = await encryptDocument(generateDocumentKey(), "delivery", DELIVERY);
    escrow.milestones[0].submission = await hex(delivery);
    expect((await call("/escrows/1/milestones/0/delivery", await login(freelancer), "PUT", { content: delivery })).status).toBe(200);
  });
});

describe("stale documents", () => {
  it("does not return terms that no longer match the on-chain hash", async () => {
    await call("/escrows/1/terms", await login(client), "PUT", { content: TERMS });
    // The escrow's hash on-chain is different from what was stored.
    escrow.termsHash = "00".repeat(32);
    const docs = (await (await call("/escrows/1/documents", await login(freelancer))).json()) as { terms: unknown };
    expect(docs.terms).toBeNull();
  });
});
