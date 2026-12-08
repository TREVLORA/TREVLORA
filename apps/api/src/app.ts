import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { MAX_DELIVERY_BYTES, MAX_TERMS_BYTES, sha256, type EscrowView } from "@trevlora/sdk";
import { createChallenge, issueToken, readToken, verifyChallenge, type AuthConfig } from "./auth.js";
import { cacheEscrows, type ChainReader } from "./chain.js";
import type { Db } from "./db.js";
import { StrKey } from "@stellar/stellar-sdk";
import { clientIp, createLimiter, rateLimit, type RateLimit } from "./ratelimit.js";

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
  /** Believe X-Forwarded-For. Only enable behind a proxy that sets it. */
  trustProxy?: boolean;
}

type Env = { Variables: { account: string } };

export function createApp(deps: AppDeps) {
  const { db, chain, auth, contractId } = deps;
  const app = new Hono<Env>();

  app.use("*", secureHeaders());
  app.use(
    "*",
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "Request body is too large" }, 413) }),
  );
  app.use(
    "*",
    cors({
      origin: (origin) => (deps.allowedOrigins.includes("*") || deps.allowedOrigins.includes(origin) ? origin : null),
      allowHeaders: ["Authorization", "Content-Type"],
      allowMethods: ["GET", "PUT", "POST", "OPTIONS"],
    }),
  );

  const byIp = rateLimit(
    createLimiter(deps.authLimit ?? { limit: 30, windowMs: 60_000 }),
    (c) => clientIp(c, deps.trustProxy ?? false),
  );
  const byWallet = rateLimit(
    createLimiter(deps.uploadLimit ?? { limit: 20, windowMs: 60_000 }),
    (c) => (c as Context<Env>).get("account"),
  );

  const readByWallet = rateLimit(
    createLimiter(deps.readLimit ?? { limit: 60, windowMs: 60_000 }),
    (c) => (c as Context<Env>).get("account"),
  );
  const readByIp = rateLimit(
    createLimiter(deps.readIpLimit ?? { limit: 300, windowMs: 60_000 }),
    (c) => clientIp(c, deps.trustProxy ?? false),
  );
  const escrows = cacheEscrows(chain, { ttlMs: deps.escrowCacheMs ?? 5000 });

  app.get("/health", (c) => c.json({ ok: true, contractId }));

  // A self-describing index, so a developer who opens the API URL knows where to start.
  app.get("/", (c) =>
    c.json({
      name: "Trevlora document service",
      contractId,
      docs: "https://github.com/TREVLORA/TREVLORA/blob/main/docs/getting-started.md",
      sdk: "TrevloraDocs in @trevlora/sdk handles sign-in and uploads for you",
      endpoints: [
        { method: "GET", path: "/health", auth: false },
        { method: "GET", path: "/auth/challenge?account=G...", auth: false },
        { method: "POST", path: "/auth/token", auth: false },
        { method: "PUT", path: "/escrows/:id/terms", auth: "client" },
        { method: "PUT", path: "/escrows/:id/milestones/:i/delivery", auth: "freelancer" },
        { method: "GET", path: "/escrows/:id/documents", auth: "any party" },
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
    try {
      const account = verifyChallenge(auth, body.transaction);
      return c.json({ token: issueToken(auth, account), account, expiresIn: auth.tokenTtl });
    } catch {
      return c.json({ error: "Invalid or unsigned challenge" }, 401);
    }
  });

  // ---- documents ------------------------------------------------------------

  const guard = async (c: Context<Env>, next: () => Promise<void>) => {
    const header = c.req.header("Authorization") ?? "";
    const account = header.startsWith("Bearer ") ? readToken(auth, header.slice(7)) : null;
    if (!account) return c.json({ error: "Sign in with your wallet first" }, 401);
    c.set("account", account);
    await next();
  };

  /** Load the escrow named in the URL and the caller's role in it. */
  async function load(c: Context<Env>, fresh = false): Promise<{ id: bigint; escrow: EscrowView; role: Role } | Response> {
    const raw = c.req.param("id") ?? "";
    if (!/^[1-9]\d{0,18}$/.test(raw)) return c.json({ error: "Invalid escrow id" }, 400);
    const id = BigInt(raw);
    const escrow = await (fresh ? escrows.fresh(id) : escrows.get(id));
    if (!escrow) return c.json({ error: "Escrow not found" }, 404);
    const account = c.get("account");
    const role: Role | null =
      account === escrow.client ? "client" : account === escrow.freelancer ? "freelancer" : account === escrow.arbiter ? "arbiter" : null;
    if (!role) return c.json({ error: "Only the parties of this escrow can access its documents" }, 403);
    return { id, escrow, role };
  }

  async function readContent(c: Context<Env>, maxBytes: number): Promise<string | Response> {
    const body = await c.req.json<{ content?: unknown }>().catch(() => ({}) as { content?: unknown });
    if (typeof body.content !== "string" || body.content.length === 0) return c.json({ error: "Missing content" }, 400);
    if (Buffer.byteLength(body.content) > maxBytes) return c.json({ error: `Content is over ${maxBytes} bytes` }, 413);
    return body.content;
  }

  const hex = async (content: string) => (await sha256(content)).toString("hex");

  // Store the agreement text. Only the client, and only if it matches the on-chain hash.
  app.put("/escrows/:id/terms", guard, byWallet, async (c) => {
    const ctx = await load(c, true);
    if (ctx instanceof Response) return ctx;
    if (ctx.role !== "client") return c.json({ error: "Only the client can upload the terms" }, 403);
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

  app.notFound((c) => c.json({ error: "Not found" }, 404));

  app.onError((e, c) => {
    console.error(e);
    return c.json({ error: "Internal error" }, 500);
  });

  return app;
}

type Role = "client" | "freelancer" | "arbiter";
