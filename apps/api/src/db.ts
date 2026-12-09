import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

/** Minimal query interface shared by PostgreSQL (production) and PGlite (dev/tests). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

const SCHEMA = [`
CREATE TABLE IF NOT EXISTS documents (
  id          BIGSERIAL PRIMARY KEY,
  contract_id TEXT        NOT NULL,
  escrow_id   BIGINT      NOT NULL,
  kind        TEXT        NOT NULL CHECK (kind IN ('terms', 'delivery')),
  -- -1 for terms, the milestone index for deliveries
  milestone   INTEGER     NOT NULL DEFAULT -1,
  -- lowercase hex SHA-256 of content; equals the hash stored on-chain
  hash        TEXT        NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  content     TEXT        NOT NULL,
  author      TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contract_id, escrow_id, kind, milestone, hash)
)`,
  `CREATE INDEX IF NOT EXISTS documents_escrow_idx ON documents (contract_id, escrow_id)`,
  // A signed sign-in challenge works once. The row is kept until the challenge would have expired anyway.
  `CREATE TABLE IF NOT EXISTS used_challenges (
  id         TEXT        PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS used_challenges_expiry_idx ON used_challenges (expires_at)`,
  // Sessions live on the server so one can be ended before its token expires.
  `CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT        PRIMARY KEY,
  account    TEXT        NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
)`,
  `CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions (account)`,
];

export interface PoolSettings {
  /** Most connections held open. */
  max: number;
  /** How long to wait for a free connection before failing, in ms. */
  connectionTimeoutMs: number;
  /** How long an unused connection is kept, in ms. */
  idleTimeoutMs: number;
  /** Longest a single statement may run, in ms. */
  statementTimeoutMs: number;
}

export const DEFAULT_POOL: PoolSettings = {
  max: 10,
  connectionTimeoutMs: 5_000,
  idleTimeoutMs: 30_000,
  statementTimeoutMs: 10_000,
};

/**
 * A PostgreSQL pool that survives its database going away. `pg` emits `error` on the pool
 * when an idle connection drops (a restart, a failover), and an `error` event nobody listens
 * for crashes the process. We log it and let the pool open a fresh connection on the next query.
 */
export function createPool(
  connectionString: string,
  settings: PoolSettings = DEFAULT_POOL,
  log: (message: string, err: unknown) => void = (m, e) => console.error(m, e),
): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: settings.max,
    connectionTimeoutMillis: settings.connectionTimeoutMs,
    idleTimeoutMillis: settings.idleTimeoutMs,
    statement_timeout: settings.statementTimeoutMs,
  });
  pool.on("error", (err) => log("PostgreSQL pool error (the connection will be replaced)", err));
  return pool;
}

export async function openDb(databaseUrl?: string, settings: PoolSettings = DEFAULT_POOL): Promise<Db> {
  let db: Db;
  if (databaseUrl) {
    const pool = createPool(databaseUrl, settings);
    db = {
      query: async (sql, params) => (await pool.query(sql, params as unknown[])).rows,
      close: () => pool.end(),
    };
  } else {
    // No DATABASE_URL: use an in-process Postgres so `pnpm dev` works with zero setup.
    // Data lives in memory (or in PGLITE_DIR) and is not meant for production.
    const lite = new PGlite(process.env.PGLITE_DIR);
    db = {
      query: async (sql, params) => (await lite.query(sql, params as unknown[])).rows as never,
      close: () => lite.close(),
    };
  }
  // One statement per query: the drivers use prepared statements.
  for (const stmt of SCHEMA) await db.query(stmt);
  return db;
}
