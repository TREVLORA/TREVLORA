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
];

export async function openDb(databaseUrl?: string): Promise<Db> {
  let db: Db;
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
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
