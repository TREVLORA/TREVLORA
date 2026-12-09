import { createHash, randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { resolveNetwork } from "@trevlora/sdk";
import type { AuthConfig } from "./auth.js";
import { DEFAULT_POOL, type PoolSettings } from "./db.js";

/** A short secret makes session tokens and the derived sign-in key guessable. */
export const MIN_PRODUCTION_SECRET = 32;

const DEFAULT_CONTRACT = "CDCBCV3WNTF24QF35QAKP4DICSY2DB54TVJ2HKZX3IZL36LDAOV5ZCFN";

/** Read a non-negative whole number from the environment. A typo must stop startup, not quietly switch a safeguard off. */
function whole(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number of 0 or more, got "${raw}"`);
  return n;
}

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  if (production && (!env.DATABASE_URL || !env.TOKEN_SECRET)) {
    throw new Error("In production set DATABASE_URL and TOKEN_SECRET (a long random string)");
  }
  // The wallet shows this name when asked to sign in, and sign-in challenges are bound to it.
  if (production && !env.HOME_DOMAIN && !env.RENDER_EXTERNAL_HOSTNAME) {
    throw new Error("In production set HOME_DOMAIN to the host name this API is served from (for example api.example.com)");
  }
  if (production && env.TOKEN_SECRET!.length < MIN_PRODUCTION_SECRET) {
    throw new Error(`TOKEN_SECRET must be at least ${MIN_PRODUCTION_SECRET} characters in production. Try: openssl rand -hex 32`);
  }
  // NETWORK picks the passphrase (sign-in challenges are bound to it) and the default RPC.
  const network = resolveNetwork(env.NETWORK, env.RPC_URL || undefined);
  // The built-in contract address is the Testnet deployment. Using it on another network would
  // point every read at an address that doesn't exist there.
  if (network.name !== "testnet" && !env.TREVLORA_CONTRACT_ID) {
    throw new Error(`On ${network.name} set TREVLORA_CONTRACT_ID: the built-in contract is the Testnet deployment`);
  }
  const tokenSecret = env.TOKEN_SECRET ?? randomBytes(32).toString("hex");
  // The sign-in key only signs challenges and holds no funds, so derive it from TOKEN_SECRET
  // unless one is given explicitly. That keeps it stable across restarts with a single secret.
  const serverKeypair = env.SERVER_SECRET
    ? Keypair.fromSecret(env.SERVER_SECRET)
    : env.TOKEN_SECRET
      ? Keypair.fromRawEd25519Seed(createHash("sha256").update(`trevlora-sep10:${tokenSecret}`).digest())
      : Keypair.random();
  const auth: AuthConfig = {
    serverKeypair,
    networkPassphrase: network.networkPassphrase,
    // RENDER_EXTERNAL_HOSTNAME is set automatically on Render.
    homeDomain: env.HOME_DOMAIN ?? env.RENDER_EXTERNAL_HOSTNAME ?? "localhost",
    tokenSecret,
    tokenTtl: whole(env, "TOKEN_TTL", 3600),
  };
  const limit = (limitVar: string, fallback: number, windowVar: string) => ({
    limit: whole(env, limitVar, fallback),
    windowMs: whole(env, windowVar, 60) * 1000,
  });
  return {
    network,
    authLimit: limit("AUTH_RATE_LIMIT", 30, "RATE_LIMIT_WINDOW"),
    uploadLimit: limit("UPLOAD_RATE_LIMIT", 20, "RATE_LIMIT_WINDOW"),
    readLimit: limit("READ_RATE_LIMIT", 60, "RATE_LIMIT_WINDOW"),
    readIpLimit: limit("READ_IP_RATE_LIMIT", 300, "RATE_LIMIT_WINDOW"),
    escrowCacheMs: whole(env, "ESCROW_CACHE_MS", 5000),
    // How often the event indexer reads new contract events, in ms. 0 turns it off.
    indexerIntervalMs: whole(env, "INDEXER_INTERVAL_MS", 15_000),
    rpcTimeoutMs: whole(env, "RPC_TIMEOUT_MS", 8000),
    // How long stored terms and deliveries are kept. 0 keeps them until their author deletes them.
    // Bearer token for GET /metrics. Without it the endpoint is not served.
    metricsToken: env.METRICS_TOKEN || undefined,
    retentionDays: whole(env, "RETENTION_DAYS", 730),
    trustProxy: env.TRUST_PROXY === "true",
    port: whole(env, "PORT", 8787),
    databaseUrl: env.DATABASE_URL,
    pool: {
      max: whole(env, "DB_POOL_MAX", DEFAULT_POOL.max),
      connectionTimeoutMs: whole(env, "DB_CONNECT_TIMEOUT_MS", DEFAULT_POOL.connectionTimeoutMs),
      idleTimeoutMs: whole(env, "DB_IDLE_TIMEOUT_MS", DEFAULT_POOL.idleTimeoutMs),
      statementTimeoutMs: whole(env, "DB_STATEMENT_TIMEOUT_MS", DEFAULT_POOL.statementTimeoutMs),
    } satisfies PoolSettings,
    contractId: env.TREVLORA_CONTRACT_ID ?? DEFAULT_CONTRACT,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()),
    auth,
    ephemeralSecrets: !env.TOKEN_SECRET,
  };
}
