import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { migrate, MIGRATIONS } from "./migrations.js";
import { jsonLogger } from "./observe.js";

/** Minimal query interface shared by PostgreSQL (production) and PGlite (dev/tests). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run several statements, with no parameters, as one batch that succeeds or fails as a whole. For migrations. */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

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
  log: (message: string, err: unknown) => void = (m, e) => jsonLogger()("error", m, { error: (e as Error)?.message ?? String(e) }),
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

/** Connect without touching the schema. `openDb` is this plus applying migrations. */
export async function openDbWithoutMigrating(databaseUrl?: string, settings: PoolSettings = DEFAULT_POOL): Promise<Db> {
  let db: Db;
  if (databaseUrl) {
    const pool = createPool(databaseUrl, settings);
    db = {
      query: async (sql, params) => (await pool.query(sql, params as unknown[])).rows,
      // Without parameters pg sends a simple query, and a batch of statements in one is a single transaction.
      exec: async (sql) => void (await pool.query(sql)),
      close: () => pool.end(),
    };
  } else {
    // No DATABASE_URL: use an in-process Postgres so `pnpm dev` works with zero setup.
    // Data lives in memory (or in PGLITE_DIR) and is not meant for production.
    const lite = new PGlite(process.env.PGLITE_DIR);
    db = {
      query: async (sql, params) => (await lite.query(sql, params as unknown[])).rows as never,
      exec: async (sql) => void (await lite.exec(sql)),
      close: () => lite.close(),
    };
  }
  return db;
}

/** Connect and bring the schema up to date. See migrations.ts, and `pnpm migrate` to inspect it. */
export async function openDb(databaseUrl?: string, settings: PoolSettings = DEFAULT_POOL): Promise<Db> {
  const db = await openDbWithoutMigrating(databaseUrl, settings);
  await migrate(db, MIGRATIONS, (m) => jsonLogger()("info", m));
  return db;
}
