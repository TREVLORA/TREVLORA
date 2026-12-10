import type { Db } from "./db.js";

/**
 * Schema changes, in order. Each one is applied once and recorded in `schema_migrations`.
 *
 * Rules for adding one:
 * - Append to the end with the next number. Never edit or reorder one that has shipped.
 * - Each `sql` runs as a single batch, so it is applied all or nothing.
 * - Write it so it is safe on a database that already has the change (`IF NOT EXISTS`), because
 *   two instances can start at the same moment, and because the first migrations describe tables
 *   that deployments created before this tool existed already have.
 */
export interface Migration {
  id: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: "documents",
    sql: `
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
);
CREATE INDEX IF NOT EXISTS documents_escrow_idx ON documents (contract_id, escrow_id);`,
  },
  {
    id: 2,
    name: "sessions and single-use challenges",
    sql: `
-- A signed sign-in challenge works once. The row is kept until the challenge would have expired anyway.
CREATE TABLE IF NOT EXISTS used_challenges (
  id         TEXT        PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS used_challenges_expiry_idx ON used_challenges (expires_at);
-- Sessions live on the server so one can be ended before its token expires.
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT        PRIMARY KEY,
  account    TEXT        NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions (account);`,
  },
  {
    id: 3,
    name: "event indexer",
    sql: `
-- Where the indexer stopped reading the contract's events, per contract.
CREATE TABLE IF NOT EXISTS indexer_state (
  contract_id TEXT        PRIMARY KEY,
  cursor      TEXT        NOT NULL,
  ledger      BIGINT      NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Every escrow event, kept after the RPC node forgets it. event_id is the RPC's own id, so re-reading is harmless.
CREATE TABLE IF NOT EXISTS indexed_events (
  contract_id TEXT        NOT NULL,
  event_id    TEXT        NOT NULL,
  escrow_id   BIGINT      NOT NULL,
  type        TEXT        NOT NULL,
  ledger      BIGINT      NOT NULL,
  at          TIMESTAMPTZ NOT NULL,
  tx_hash     TEXT        NOT NULL,
  data        JSONB       NOT NULL,
  PRIMARY KEY (contract_id, event_id)
);
CREATE INDEX IF NOT EXISTS indexed_events_escrow_idx ON indexed_events (contract_id, escrow_id, ledger, event_id);
-- The latest known parties and status of each escrow, read from the chain whenever an event touches it.
CREATE TABLE IF NOT EXISTS indexed_escrows (
  contract_id TEXT        NOT NULL,
  escrow_id   BIGINT      NOT NULL,
  client      TEXT        NOT NULL,
  freelancer  TEXT        NOT NULL,
  arbiter     TEXT,
  status      TEXT        NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contract_id, escrow_id)
);
CREATE INDEX IF NOT EXISTS indexed_escrows_client_idx ON indexed_escrows (contract_id, client);
CREATE INDEX IF NOT EXISTS indexed_escrows_freelancer_idx ON indexed_escrows (contract_id, freelancer);
CREATE INDEX IF NOT EXISTS indexed_escrows_arbiter_idx ON indexed_escrows (contract_id, arbiter);`,
  },
  {
    id: 4,
    name: "indexed approvers",
    sql: `
-- The extra approvers an escrow names, so each can find the escrows waiting on them.
ALTER TABLE indexed_escrows ADD COLUMN IF NOT EXISTS approvers TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS indexed_escrows_approvers_idx ON indexed_escrows USING GIN (approvers);`,
  },
];

export interface MigrationStatus {
  applied: { id: number; name: string }[];
  pending: { id: number; name: string }[];
  /** Applied here but unknown to this version of the code: the database is newer than the service. */
  unknown: number[];
}

const TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id         INTEGER     PRIMARY KEY,
  name       TEXT        NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`;

export async function migrationStatus(db: Db, migrations: Migration[] = MIGRATIONS): Promise<MigrationStatus> {
  await db.query(TABLE);
  const done = await db.query<{ id: number | string; name: string }>("SELECT id, name FROM schema_migrations ORDER BY id");
  const doneIds = new Set(done.map((r) => Number(r.id)));
  const known = new Set(migrations.map((m) => m.id));
  return {
    applied: migrations.filter((m) => doneIds.has(m.id)).map(({ id, name }) => ({ id, name })),
    pending: migrations.filter((m) => !doneIds.has(m.id)).map(({ id, name }) => ({ id, name })),
    unknown: [...doneIds].filter((id) => !known.has(id)),
  };
}

/**
 * Apply every migration that hasn't been applied yet, in order. Refuses to run if the database
 * records a migration this code doesn't know, because that means an older service is pointed at a
 * newer schema and could write rows the newer code doesn't expect.
 */
export async function migrate(
  db: Db,
  migrations: Migration[] = MIGRATIONS,
  log: (message: string) => void = () => {},
): Promise<number[]> {
  const status = await migrationStatus(db, migrations);
  if (status.unknown.length > 0) {
    throw new Error(
      `The database has migrations this version doesn't know (${status.unknown.join(", ")}). Deploy the newer service, or restore an older database.`,
    );
  }
  const ran: number[] = [];
  for (const m of migrations) {
    if (status.pending.every((p) => p.id !== m.id)) continue;
    log(`Applying migration ${m.id}: ${m.name}`);
    await db.exec(m.sql);
    await db.query("INSERT INTO schema_migrations (id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING", [m.id, m.name]);
    ran.push(m.id);
  }
  return ran;
}
