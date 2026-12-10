import { afterEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { migrate, migrationStatus, MIGRATIONS, type Migration } from "../src/migrations.js";
import type { Db } from "../src/db.js";

const dbs: Db[] = [];
/** A new empty in-process Postgres. */
function fresh(): Db {
  const lite = new PGlite();
  const db: Db = {
    query: async (sql, params) => (await lite.query(sql, params as unknown[])).rows as never,
    exec: async (sql) => void (await lite.exec(sql)),
    close: () => lite.close(),
  };
  dbs.push(db);
  return db;
}
afterEach(async () => {
  await Promise.all(dbs.splice(0).map((d) => d.close()));
});

const tables = async (db: Db) =>
  (await db.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.tablename);

describe("migrate", () => {
  it("builds the whole schema on an empty database, and records each step", async () => {
    const db = fresh();
    expect(await migrate(db)).toEqual(MIGRATIONS.map((m) => m.id));
    expect(await tables(db)).toEqual(["documents", "indexed_escrows", "indexed_events", "indexer_state", "schema_migrations", "sessions", "used_challenges"]);
    expect((await migrationStatus(db)).pending).toEqual([]);
  });

  it("does nothing the second time", async () => {
    const db = fresh();
    await migrate(db);
    expect(await migrate(db)).toEqual([]);
  });

  it("upgrades a database made by the old boot-time schema, keeping its documents", async () => {
    const db = fresh();
    // What a deployment had before migrations existed: just the documents table and its index.
    await db.exec(MIGRATIONS[0].sql);
    await db.query(
      "INSERT INTO documents (contract_id, escrow_id, kind, milestone, hash, content, author) VALUES ('C1', 7, 'terms', -1, $1, 'the terms', 'GA')",
      ["a".repeat(64)],
    );
    expect((await migrationStatus(db)).applied).toEqual([]); // nothing recorded yet

    expect(await migrate(db)).toEqual(MIGRATIONS.map((m) => m.id));

    expect(await tables(db)).toContain("sessions");
    const rows = await db.query<{ content: string }>("SELECT content FROM documents");
    expect(rows).toEqual([{ content: "the terms" }]);
  });

  it("upgrades from a partly migrated database by running only what is missing", async () => {
    const db = fresh();
    await migrate(db, [MIGRATIONS[0]]);
    expect((await migrationStatus(db)).pending.map((m) => m.id)).toEqual([2, 3, 4]);
    expect(await migrate(db)).toEqual([2, 3, 4]);
  });

  it("applies a migration all or nothing", async () => {
    const db = fresh();
    const bad: Migration[] = [{ id: 1, name: "broken", sql: "CREATE TABLE half (id INT); CREATE TABLE half (id INT);" }];
    await expect(migrate(db, bad)).rejects.toThrow();
    expect(await tables(db)).not.toContain("half");
    expect((await migrationStatus(db, bad)).pending.map((m) => m.id)).toEqual([1]); // not recorded
  });

  it("refuses to run against a database newer than the code", async () => {
    const db = fresh();
    await migrate(db);
    await db.query("INSERT INTO schema_migrations (id, name) VALUES (99, 'from the future')");
    await expect(migrate(db)).rejects.toThrow(/99/);
  });

  it("keeps the migration list in order with no gaps", () => {
    expect(MIGRATIONS.map((m) => m.id)).toEqual(MIGRATIONS.map((_, i) => i + 1));
  });
});
