import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, DEFAULT_POOL, openDb, type Db } from "../src/db.js";

const HASH = "a".repeat(64);
let db: Db;
beforeAll(async () => { db = await openDb(); });
afterAll(() => db.close());

const insert = (over: Partial<Record<string, unknown>> = {}) => {
  const v = { contract: "C1", escrow: 1, kind: "terms", milestone: -1, hash: HASH, ...over };
  return db.query(
    "INSERT INTO documents (contract_id, escrow_id, kind, milestone, hash, content, author) VALUES ($1,$2,$3,$4,$5,'x','GA')",
    [v.contract, v.escrow, v.kind, v.milestone, v.hash],
  );
};

describe("documents schema", () => {
  it("is idempotent to open and starts empty", async () => {
    expect(await db.query("SELECT 1 FROM documents")).toEqual([]);
  });

  it("rejects an unknown document kind", async () => {
    await expect(insert({ kind: "invoice" })).rejects.toThrow();
  });

  it("rejects hashes that are not 64 lowercase hex characters", async () => {
    await expect(insert({ hash: "A".repeat(64) })).rejects.toThrow();
    await expect(insert({ hash: "abc" })).rejects.toThrow();
  });

  it("rejects the same document stored twice but allows other milestones and hashes", async () => {
    await insert({ escrow: 2 });
    await expect(insert({ escrow: 2 })).rejects.toThrow();
    await insert({ escrow: 2, kind: "delivery", milestone: 0 });
    await insert({ escrow: 2, kind: "delivery", milestone: 0, hash: "b".repeat(64) });
    await insert({ escrow: 2, contract: "C2" });
  });

  it("defaults the milestone to -1 and stamps created_at", async () => {
    await db.query("INSERT INTO documents (contract_id, escrow_id, kind, hash, content, author) VALUES ('C9',9,'terms',$1,'x','GA')", [HASH]);
    const [row] = await db.query<{ milestone: number; created_at: Date }>("SELECT milestone, created_at FROM documents WHERE contract_id='C9'");
    expect(row.milestone).toBe(-1);
    expect(row.created_at).toBeInstanceOf(Date);
  });
});

describe("PostgreSQL pool", () => {
  it("logs an idle-connection error instead of crashing the process", async () => {
    const logged: string[] = [];
    const pool = createPool("postgres://u:p@127.0.0.1:1/none", DEFAULT_POOL, (m) => logged.push(m));
    // Without a listener, emitting "error" on an EventEmitter throws.
    expect(() => pool.emit("error", new Error("terminating connection due to administrator command"))).not.toThrow();
    expect(logged).toHaveLength(1);
    await pool.end();
  });

  it("applies the configured timeouts", async () => {
    const pool = createPool("postgres://u:p@127.0.0.1:1/none", { max: 3, connectionTimeoutMs: 1000, idleTimeoutMs: 2000, statementTimeoutMs: 3000 });
    const o = pool.options as unknown as Record<string, unknown>;
    expect([o.max, o.connectionTimeoutMillis, o.idleTimeoutMillis, o.statement_timeout]).toEqual([3, 1000, 2000, 3000]);
    await pool.end();
  });
});
