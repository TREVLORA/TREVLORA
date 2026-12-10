import { timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { containsNul, MAX_DELIVERY_BYTES, MAX_TERMS_BYTES, sha256, type EscrowView } from "@trevlora/sdk";
import { createChallenge, issueToken, newSessionId, readToken, verifyChallenge, type AuthConfig } from "./auth.js";
import { consumeChallenge, createSession, revokeAllSessions, revokeSession, sessionActive } from "./sessions.js";
import { cacheEscrows, ChainUnavailableError, withTimeout, type ChainReader } from "./chain.js";
import type { Db } from "./db.js";
import { StrKey } from "@stellar/stellar-sdk";
import { clientIp, createLimiter, rateLimit, type RateLimit } from "./ratelimit.js";
import { Metrics, observe, silentLogger, type Logger } from "./observe.js";

// Shared with the web app, so the form can refuse text the service would reject.
export { MAX_TERMS_BYTES, MAX_DELIVERY_BYTES };
/**
 * Hard cap on any request body, checked before it is read into memory. Text can grow
 * up to six times when JSON-escaped, so this sits well above the content limits and
 * only exists to stop oversized bodies from using up memory.
 */
export const MAX_BODY_BYTES = 512 * 1024;

export interface AppDeps {
  db: Db;
  chain: ChainReader;
  auth: AuthConfig;
  contractId: string;
  allowedOrigins: string[];
  /** Per-IP limit on the sign-in endpoints. Default 30 per minute; limit 0 disables. */
  authLimit?: RateLimit;
  /** Per-wallet limit on document uploads. Default 20 per minute; limit 0 disables. */
  uploadLimit?: RateLimit;
  /** Per-wallet limit on reading documents. Default 60 per minute; limit 0 disables. */
  readLimit?: RateLimit;
  /** Per-IP limit on reading documents, across wallets. Default 300 per minute; limit 0 disables. */
  readIpLimit?: RateLimit;
  /** How long an escrow read from the chain is reused for reading documents. Default 5000; 0 disables. */
  escrowCacheMs?: number;
  /** How long `/ready` waits for the database and the RPC node, in ms. Default 3000. */
  readyTimeoutMs?: number;
  /** Where to write structured logs. Default: nowhere. */
  logger?: Logger;
  /** Serve `GET /metrics` to a caller who sends this bearer token. Unset: the endpoint doesn't exist. */
  metricsToken?: string;
  /** The event indexer is running, so `/indexer/*` can answer. Default false: those routes return 503. */
  indexer?: boolean;
  /** Believe X-Forwarded-For. Only enable behind a proxy that sets it. */
  trustProxy?: boolean;
}

type Env = { Variables: { account: string; session: string; requestId: string } };

export function createApp(deps: AppDeps) {
  const { db, chain, auth, contractId } = deps;
  const app = new Hono<Env>();

  const logger = deps.logger ?? silentLogger;
  const metrics = new Metrics();
  // First, so the id and the timer cover everything below, including rate-limited and failed requests.
  app.use("*", observe(logger, metrics));
  app.use("*", secureHeaders());
  app.use(
    "*",
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "Request body is too large" }, 413) }),
  );
  app.use(
    "*",
    cors({
      origin: (origin) => (deps.allowedOrigins.includes("*") || deps.allowedOrigins.includes(origin) ? origin : null),
      allowHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
      exposeHeaders: ["X-Request-Id", "Retry-After"],
      allowMethods: ["GET", "PUT", "POST", "DELETE", "OPTIONS"],
    }),
  );

  // Sign-in and document routes carry tokens and private text. No browser, proxy or CDN may keep them.
  for (const path of ["/auth/*", "/escrows/*"]) {
    app.use(path, async (c, next) => {
      await next();
      c.res.headers.set("Cache-Control", "no-store");
    });
  }

  const byIp = rateLimit(
    createLimiter(deps.authLimit ?? { limit: 30, windowMs: 60_000 }),
    (c) => clientIp(c, deps.trustProxy ?? false),
    () => metrics.rateLimitHit("auth"),
  );
  const byWallet = rateLimit(
    createLimiter(deps.uploadLimit ?? { limit: 20, windowMs: 60_000 }),
    (c) => (c as Context<Env>).get("account"),
    () => metrics.rateLimitHit("upload"),
  );

  const readByWallet = rateLimit(
    createLimiter(deps.readLimit ?? { limit: 60, windowMs: 60_000 }),
    (c) => (c as Context<Env>).get("account"),
    () => metrics.rateLimitHit("read_wallet"),
  );
  const readByIp = rateLimit(
    createLimiter(deps.readIpLimit ?? { limit: 300, windowMs: 60_000 }),
    (c) => clientIp(c, deps.trustProxy ?? false),
    () => metrics.rateLimitHit("read_ip"),
  );
  const escrows = cacheEscrows(chain, { ttlMs: deps.escrowCacheMs ?? 5000 });

  // Counters for a monitoring system. Off unless a token is configured, since it describes traffic.
  if (deps.metricsToken) {
    const want = Buffer.from(`Bearer ${deps.metricsToken}`);
    app.get("/metrics", (c) => {
      const got = Buffer.from(c.req.header("Authorization") ?? "");
      if (got.length !== want.length || !timingSafeEqual(got, want)) return c.json({ error: "Unauthorized" }, 401);
      c.header("Content-Type", "text/plain; version=0.0.4");
      return c.body(metrics.render());
    });
  }

  // Liveness: the process is up. It never touches the database or the chain.
  app.get("/health", (c) => c.json({ ok: true, contractId }));

  // Readiness: the database and the RPC node both answer. The result is reused for a few seconds
  // so a health check that runs often cannot turn into load on either.
  const READY_CACHE_MS = 5_000;
  let ready: { at: number; body: { ok: boolean; database: boolean; rpc: boolean | null } } | null = null;
  app.get("/ready", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!ready || Date.now() - ready.at > READY_CACHE_MS) {
      const check = (work: Promise<unknown>) =>
        withTimeout(work, deps.readyTimeoutMs ?? 3_000, "Check").then(
          () => true,
          () => false,
        );
      const [database, rpc] = await Promise.all([
        check(db.query("SELECT 1", [])),
        chain.ping ? check(chain.ping()) : Promise.resolve(null),
      ]);
      ready = { at: Date.now(), body: { ok: database && rpc !== false, database, rpc } };
    }
    if (!ready.body.ok) c.header("Retry-After", "5");
    return c.json(ready.body, ready.body.ok ? 200 : 503);
  });

  // A self-describing index, so a developer who opens the API URL knows where to start.
  app.get("/", (c) =>
    c.json({
      name: "Trevlora document service",
      contractId,
      docs: "https://github.com/TREVLORA/TREVLORA/blob/main/docs/getting-started.md",
      sdk: "TrevloraDocs in @trevlora/sdk handles sign-in and uploads for you",
      endpoints: [
        { method: "GET", path: "/health", auth: false },
        { method: "GET", path: "/ready", auth: false },
        { method: "GET", path: "/auth/challenge?account=G...", auth: false },
        { method: "POST", path: "/auth/token", auth: false },
        { method: "POST", path: "/auth/logout", auth: "session" },
        { method: "POST", path: "/auth/logout-all", auth: "session" },
        { method: "PUT", path: "/escrows/:id/terms", auth: "any party" },
        { method: "PUT", path: "/escrows/:id/milestones/:i/delivery", auth: "freelancer" },
        { method: "GET", path: "/escrows/:id/documents", auth: "any party" },
        { method: "DELETE", path: "/escrows/:id/documents", auth: "the author" },
      ],
    }),
  );

  // ---- SEP-10 wallet sign-in ------------------------------------------------

  app.get("/auth/challenge", byIp, (c) => {
    const account = c.req.query("account") ?? "";
    if (!StrKey.isValidEd25519PublicKey(account)) return c.json({ error: "Invalid Stellar account" }, 400);
    return c.json({ transaction: createChallenge(auth, account), network_passphrase: auth.networkPassphrase });
  });

  app.post("/auth/token", byIp, async (c) => {
    const body = await c.req.json<{ transaction?: string }>().catch(() => ({}) as { transaction?: string });
    if (!body.transaction) return c.json({ error: "Missing transaction" }, 400);
    let verified;
    try {
      verified = verifyChallenge(auth, body.transaction);
    } catch {
      return c.json({ error: "Invalid or unsigned challenge" }, 401);
    }
    // A challenge signs one session. Replaying a captured one must not open another.
    if (!(await consumeChallenge(db, verified.challengeId, verified.expiresAt))) {
      return c.json({ error: "This sign-in request was already used. Ask for a new one." }, 401);
    }
    const sid = newSessionId();
    await createSession(db, sid, verified.account, Math.floor(Date.now() / 1000) + auth.tokenTtl);
    return c.json({ token: issueToken(auth, verified.account, sid), account: verified.account, expiresIn: auth.tokenTtl });
  });

  // ---- documents ------------------------------------------------------------

  const guard = async (c: Context<Env>, next: () => Promise<void>) => {
    const header = c.req.header("Authorization") ?? "";
    const session = header.startsWith("Bearer ") ? readToken(auth, header.slice(7)) : null;
    // A correctly signed token still has to name a live session: it may have been ended.
    if (!session || !(await sessionActive(db, session.sid, session.account))) {
      return c.json({ error: "Sign in with your wallet first" }, 401);
    }
    c.set("account", session.account);
    c.set("session", session.sid);
    await next();
  };

  // End this session, or every session of the account. Safe to repeat.
  app.post("/auth/logout", guard, async (c) => {
    await revokeSession(db, c.get("session"));
    return c.json({ ok: true });
  });
  app.post("/auth/logout-all", guard, async (c) => {
    return c.json({ ok: true, ended: await revokeAllSessions(db, c.get("account")) });
  });

  /** Load the escrow named in the URL and the caller's role in it. */
  async function load(c: Context<Env>, fresh = false): Promise<{ id: bigint; escrow: EscrowView; role: Role } | Response> {
    const raw = c.req.param("id") ?? "";
    if (!/^[1-9]\d{0,18}$/.test(raw)) return c.json({ error: "Invalid escrow id" }, 400);
    const id = BigInt(raw);
    const escrow = await (fresh ? escrows.fresh(id) : escrows.get(id));
    if (!escrow) return c.json({ error: "Escrow not found" }, 404);
    const account = c.get("account");
    const role: Role | null =
      account === escrow.client ? "client" : account === escrow.freelancer ? "freelancer" : account === escrow.arbiter ? "arbiter" : escrow.approvers?.includes(account) ? "approver" : null;
    if (!role) return c.json({ error: "Only the parties of this escrow can access its documents" }, 403);
    return { id, escrow, role };
  }

  async function readContent(c: Context<Env>, maxBytes: number): Promise<string | Response> {
    const body = await c.req.json<{ content?: unknown }>().catch(() => ({}) as { content?: unknown });
    if (typeof body.content !== "string" || body.content.length === 0) return c.json({ error: "Missing content" }, 400);
    if (Buffer.byteLength(body.content) > maxBytes) return c.json({ error: `Content is over ${maxBytes} bytes` }, 413);
    // PostgreSQL text cannot hold a NUL character, so storing it would fail with a 500.
    if (containsNul(body.content)) return c.json({ error: "Content can't contain a NUL (U+0000) character" }, 422);
    return body.content;
  }

  const hex = async (content: string) => (await sha256(content)).toString("hex");

  // Store the agreement text. Any party may, because the text must hash to the on-chain value, so
  // whoever holds the original can restore it (the client's browser may be the only copy otherwise).
  app.put("/escrows/:id/terms", guard, byWallet, async (c) => {
    const ctx = await load(c, true);
    if (ctx instanceof Response) return ctx;
    const content = await readContent(c, MAX_TERMS_BYTES);
    if (content instanceof Response) return content;
    const hash = await hex(content);
    if (hash !== ctx.escrow.termsHash) {
      return c.json({ error: "These terms don't match the fingerprint recorded on-chain for this escrow" }, 422);
    }
    await db.query(
      `INSERT INTO documents (contract_id, escrow_id, kind, milestone, hash, content, author)
       VALUES ($1, $2, 'terms', -1, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [contractId, ctx.id.toString(), hash, content, c.get("account")],
    );
    return c.json({ ok: true, hash });
  });

  // Delete what the caller uploaded for this escrow. The author is recorded with every document, so
  // this needs no chain read: it works even when the node is down or the escrow is archived. It does
  // not touch the on-chain hashes, so the same text can be uploaded again later.
  app.delete("/escrows/:id/documents", guard, byWallet, async (c) => {
    const raw = c.req.param("id") ?? "";
    if (!/^[1-9]\d{0,18}$/.test(raw)) return c.json({ error: "Invalid escrow id" }, 400);
    const rows = await db.query(
      "DELETE FROM documents WHERE contract_id = $1 AND escrow_id = $2 AND author = $3 RETURNING id",
      [contractId, raw, c.get("account")],
    );
    return c.json({ ok: true, deleted: rows.length });
  });

  // Store a delivery. Only the freelancer, and only if it matches the milestone's on-chain submission.
  app.put("/escrows/:id/milestones/:milestone/delivery", guard, byWallet, async (c) => {
    const ctx = await load(c, true);
    if (ctx instanceof Response) return ctx;
    if (ctx.role !== "freelancer") return c.json({ error: "Only the freelancer can upload deliveries" }, 403);
    const raw = c.req.param("milestone") ?? "";
    const index = /^\d{1,3}$/.test(raw) ? Number(raw) : -1;
    const milestone = ctx.escrow.milestones[index];
    if (!milestone) return c.json({ error: "Milestone not found" }, 404);
    const content = await readContent(c, MAX_DELIVERY_BYTES);
    if (content instanceof Response) return content;
    const hash = await hex(content);
    if (hash !== milestone.submission) {
      return c.json({ error: "Submit this delivery on-chain first. Its fingerprint doesn't match the milestone's current submission" }, 422);
    }
    await db.query(
      `INSERT INTO documents (contract_id, escrow_id, kind, milestone, hash, content, author)
       VALUES ($1, $2, 'delivery', $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [contractId, ctx.id.toString(), index, hash, content, c.get("account")],
    );
    return c.json({ ok: true, hash });
  });

  // Everything stored for an escrow. Parties only.
  app.get("/escrows/:id/documents", readByIp, guard, readByWallet, async (c) => {
    const ctx = await load(c);
    if (ctx instanceof Response) return ctx;
    const rows = await db.query<{ kind: string; milestone: number; hash: string; content: string; author: string; created_at: string }>(
      `SELECT kind, milestone, hash, content, author, created_at FROM documents
       WHERE contract_id = $1 AND escrow_id = $2 ORDER BY created_at, id`,
      [contractId, ctx.id.toString()],
    );
    const terms = rows.find((r) => r.kind === "terms" && r.hash === ctx.escrow.termsHash);
    return c.json({
      terms: terms ? { hash: terms.hash, content: terms.content, createdAt: terms.created_at } : null,
      deliveries: rows
        .filter((r) => r.kind === "delivery")
        .map((r) => ({
          milestone: r.milestone,
          hash: r.hash,
          content: r.content,
          createdAt: r.created_at,
          // The delivery the client is currently asked to review.
          current: ctx.escrow.milestones[r.milestone]?.submission === r.hash,
        })),
    });
  });

  // What the indexer has stored. It is all public chain data, so no sign-in is needed.
  const indexerOff = (c: Context<Env>) =>
    c.json({ error: "The event indexer is not running on this server. Read from the chain instead." }, 503);

  /** Escrows where `party` is the client, freelancer, arbiter or an extra approver, newest first. */
  app.get("/indexer/escrows", readByIp, async (c) => {
    if (!deps.indexer) return indexerOff(c);
    const party = c.req.query("party") ?? "";
    if (!StrKey.isValidEd25519PublicKey(party) && !StrKey.isValidContract(party)) {
      return c.json({ error: "Pass party=<a Stellar address>" }, 400);
    }
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 200) || 200, 1), 500);
    const rows = await db.query<{ escrow_id: string; client: string; freelancer: string; arbiter: string | null; approvers: string[]; status: string; updated_at: string }>(
      `SELECT escrow_id::text, client, freelancer, arbiter, approvers, status, updated_at FROM indexed_escrows
       WHERE contract_id = $1 AND (client = $2 OR freelancer = $2 OR arbiter = $2 OR $2 = ANY(approvers))
       ORDER BY escrow_id DESC LIMIT $3`,
      [contractId, party, limit],
    );
    const state = await db.query<{ ledger: string }>("SELECT ledger::text FROM indexer_state WHERE contract_id = $1", [contractId]);
    const newest = await db.query<{ id: string | null }>("SELECT max(escrow_id)::text AS id FROM indexed_escrows WHERE contract_id = $1", [contractId]);
    return c.json({
      // The highest escrow id the indexer knows of, for any party. Escrows made after it may be missing here.
      newestIndexedId: Number(newest[0]?.id ?? 0),
      // The newest ledger the indexer has read. Anything newer is not in this answer yet.
      indexedLedger: state[0] ? Number(state[0].ledger) : null,
      escrows: rows.map((r) => ({
        id: Number(r.escrow_id), client: r.client, freelancer: r.freelancer, arbiter: r.arbiter, approvers: r.approvers ?? [], status: r.status, updatedAt: r.updated_at,
      })),
    });
  });

  /** An escrow's stored history, oldest first, including events the RPC node has already dropped. */
  app.get("/indexer/escrows/:id/events", readByIp, async (c) => {
    if (!deps.indexer) return indexerOff(c);
    const id = c.req.param("id") ?? "";
    if (!/^[1-9]\d{0,18}$/.test(id)) return c.json({ error: "Invalid escrow id" }, 400);
    const rows = await db.query<{ event_id: string; type: string; ledger: string; at: string; tx_hash: string; data: unknown }>(
      `SELECT event_id, type, ledger::text, at, tx_hash, data FROM indexed_events
       WHERE contract_id = $1 AND escrow_id = $2 ORDER BY ledger, event_id`,
      [contractId, id],
    );
    return c.json({
      events: rows.map((r) => ({ id: r.event_id, type: r.type, ledger: Number(r.ledger), at: r.at, txHash: r.tx_hash, data: r.data })),
    });
  });

  app.notFound((c) => c.json({ error: "Not found" }, 404));

  app.onError((e, c) => {
    if (e instanceof ChainUnavailableError) {
      c.header("Retry-After", "5");
      return c.json({ error: "The Stellar network isn't answering. Try again in a few seconds." }, 503);
    }
    if ((e as { code?: string } | null)?.code === "EscrowArchived") {
      return c.json({ error: "This escrow's data has expired on the network. A party needs to restore it in the app first." }, 409);
    }
    logger("error", "unhandled error", { requestId: c.get("requestId"), error: (e as Error)?.message ?? String(e), stack: (e as Error)?.stack });
    return c.json({ error: "Internal error" }, 500);
  });

  return app;
}

type Role = "client" | "freelancer" | "arbiter" | "approver";
