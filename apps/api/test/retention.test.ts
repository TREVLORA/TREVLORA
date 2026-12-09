import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/db.js";
import { purgeOldDocuments } from "../src/retention.js";

let db: Db;
beforeAll(async () => { db = await openDb(); });
afterAll(() => db.close());
beforeEach(() => db.query("TRUNCATE documents"));

const add = (hash: string, ageDays: number) =>
  db.query(
    "INSERT INTO documents (contract_id, escrow_id, kind, milestone, hash, content, author, created_at) VALUES ('C', 1, 'terms', -1, $1, 'x', 'GA', now() - make_interval(days => $2))",
    [hash, ageDays],
  );

describe("purgeOldDocuments", () => {
  it("removes documents older than the retention period and keeps newer ones", async () => {
    await add("a".repeat(64), 800);
    await add("b".repeat(64), 100);
    expect(await purgeOldDocuments(db, 730)).toBe(1);
    expect((await db.query<{ hash: string }>("SELECT hash FROM documents")).map((r) => r.hash)).toEqual(["b".repeat(64)]);
  });
  it("keeps everything when the period is 0", async () => {
    await add("a".repeat(64), 5000);
    expect(await purgeOldDocuments(db, 0)).toBe(0);
    expect(await db.query("SELECT 1 FROM documents")).toHaveLength(1);
  });
});
