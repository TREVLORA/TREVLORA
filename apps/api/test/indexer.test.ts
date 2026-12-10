import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ContractEventsPage, EscrowEvent, EscrowView } from "@trevlora/sdk";
import type { ChainReader } from "../src/chain.js";
import { openDb, type Db } from "../src/db.js";
import { indexOnce, jsonSafe, scheduleIndexer, type EventSource } from "../src/indexer.js";

let db: Db;
beforeAll(async () => { db = await openDb(); });
afterAll(() => db.close());
beforeEach(async () => {
  await db.query("TRUNCATE indexer_state");
  await db.query("TRUNCATE indexed_events");
  await db.query("TRUNCATE indexed_escrows");
});

const ev = (n: number, escrowId: bigint, type = "escrow_funded", data: Record<string, unknown> = {}): EscrowEvent => ({
  id: `ev${n}`, type: type as EscrowEvent["type"], escrowId, data, ledger: 100 + n, at: new Date(`2027-01-0${n}T00:00:00Z`), txHash: `tx${n}`,
});
const pg = (events: EscrowEvent[], cursor: string, caughtUp: boolean): ContractEventsPage => ({ events, cursor, latestLedger: 500, caughtUp });

function source(pages: ContractEventsPage[]) {
  const calls: unknown[] = [];
  const s: EventSource = {
    page: async (from) => { calls.push(from); return pages.shift()!; },
    oldestLedger: async () => 42,
  };
  return { s, calls };
}
const chain = (known: Record<string, Partial<EscrowView>>, fail = false): ChainReader => ({
  getEscrow: async (id) => {
    if (fail) throw new Error("rpc down");
    const e = known[id.toString()];
    return e ? ({ id, status: "Funded", arbiter: null, ...e } as EscrowView) : null;
  },
});
const deps = (s: EventSource, c: ChainReader) => ({ db, source: s, chain: c, contractId: "C1" });

describe("indexOnce", () => {
  it("starts at the oldest ledger, stores events and the parties of the escrows they touch", async () => {
    const { s, calls } = source([pg([ev(1, 1n, "escrow_created"), ev(2, 2n)], "cur-1", true)]);
    const r = await indexOnce(deps(s, chain({ "1": { client: "GA", freelancer: "GB", arbiter: "GC" }, "2": { client: "GD", freelancer: "GA" } })));
    expect(r).toEqual({ events: 2, escrows: 2, caughtUp: true });
    expect(calls).toEqual([{ startLedger: 42 }]);
    const rows = await db.query<{ escrow_id: string; client: string; arbiter: string | null }>("SELECT escrow_id::text, client, arbiter FROM indexed_escrows ORDER BY escrow_id");
    expect(rows).toEqual([
      { escrow_id: "1", client: "GA", arbiter: "GC" },
      { escrow_id: "2", client: "GD", arbiter: null },
    ]);
  });

  it("stores the approvers an escrow names", async () => {
    const { s } = source([pg([ev(1, 1n)], "cur-1", true)]);
    await indexOnce(deps(s, chain({ "1": { client: "GA", freelancer: "GB", approvers: ["GX", "GY"] } })));
    const rows = await db.query<{ approvers: string[] }>("SELECT approvers FROM indexed_escrows");
    expect(rows).toEqual([{ approvers: ["GX", "GY"] }]);
  });

  it("continues from the saved cursor and follows several pages", async () => {
    const first = source([pg([ev(1, 1n)], "cur-1", false), pg([ev(2, 1n)], "cur-2", true)]);
    const known = { "1": { client: "GA", freelancer: "GB" } };
    await indexOnce(deps(first.s, chain(known)));
    expect(first.calls).toEqual([{ startLedger: 42 }, { cursor: "cur-1" }]);
    const second = source([pg([], "cur-3", true)]);
    await indexOnce(deps(second.s, chain(known)));
    expect(second.calls).toEqual([{ cursor: "cur-2" }]);
  });

  it("running the same events again does not duplicate them", async () => {
    const known = { "1": { client: "GA", freelancer: "GB" } };
    await indexOnce(deps(source([pg([ev(1, 1n)], "c", true)]).s, chain(known)));
    await db.query("TRUNCATE indexer_state");
    await indexOnce(deps(source([pg([ev(1, 1n)], "c", true)]).s, chain(known)));
    expect(await db.query("SELECT 1 FROM indexed_events")).toHaveLength(1);
  });

  it("does not move the cursor when the chain cannot be read, so the page is read again", async () => {
    await expect(indexOnce(deps(source([pg([ev(1, 1n)], "c", true)]).s, chain({}, true)))).rejects.toThrow("rpc down");
    expect(await db.query("SELECT 1 FROM indexer_state")).toHaveLength(0);
    const again = source([pg([ev(1, 1n)], "c", true)]);
    await indexOnce(deps(again.s, chain({ "1": { client: "GA", freelancer: "GB" } })));
    expect(again.calls).toEqual([{ startLedger: 42 }]);
    expect(await db.query("SELECT 1 FROM indexer_state")).toHaveLength(1);
  });

  it("keeps escrows of different contracts apart and stops after maxPages", async () => {
    const { s } = source([pg([], "a", false), pg([], "b", false), pg([], "c", false)]);
    const r = await indexOnce({ ...deps(s, chain({})), maxPages: 2 });
    expect(r.caughtUp).toBe(false);
    expect((await db.query<{ cursor: string }>("SELECT cursor FROM indexer_state WHERE contract_id = 'C1'"))[0].cursor).toBe("b");
    expect(await db.query("SELECT 1 FROM indexer_state WHERE contract_id = 'C2'")).toHaveLength(0);
  });

  it("stores amounts and hashes as JSON text", async () => {
    await indexOnce(deps(source([pg([ev(1, 1n, "escrow_created", { total_amount: 5n, terms_hash: new Uint8Array([1, 255]) })], "c", true)]).s, chain({ "1": { client: "GA", freelancer: "GB" } })));
    const [row] = await db.query<{ data: Record<string, string> }>("SELECT data FROM indexed_events");
    expect(row.data).toEqual({ total_amount: "5", terms_hash: "01ff" });
  });
});

describe("jsonSafe", () => {
  it("converts nested bigints and bytes and leaves other values alone", () => {
    expect(jsonSafe({ a: [1n, { b: new Uint8Array([10]) }], c: "x", d: null, e: 3 })).toEqual({ a: ["1", { b: "0a" }], c: "x", d: null, e: 3 });
  });
});

describe("scheduleIndexer", () => {
  it("does nothing when the interval is 0", () => {
    let called = false;
    const s: EventSource = { page: async () => { called = true; return pg([], "c", true); }, oldestLedger: async () => 1 };
    scheduleIndexer(deps(s, chain({})), 0)();
    expect(called).toBe(false);
  });

  it("logs a failed run instead of throwing", async () => {
    const logs: string[] = [];
    const s: EventSource = { page: async () => { throw new Error("boom"); }, oldestLedger: async () => 1 };
    const stop = scheduleIndexer(deps(s, chain({})), 60_000, (_l, m, f) => logs.push(`${m}: ${f?.error}`));
    await new Promise((r) => setTimeout(r, 50));
    stop();
    expect(logs).toEqual(["Indexer run failed: boom"]);
  });
});
