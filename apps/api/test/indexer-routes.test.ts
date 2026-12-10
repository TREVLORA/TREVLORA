import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { createApp } from "../src/app.js";
import type { AuthConfig } from "../src/auth.js";
import { openDb, type Db } from "../src/db.js";

let db: Db;
const A = Keypair.random().publicKey();
const B = Keypair.random().publicKey();
const C = Keypair.random().publicKey();
const auth = { serverKeypair: Keypair.random(), networkPassphrase: "Test SDF Network ; September 2015", homeDomain: "localhost", tokenSecret: "s".repeat(32), tokenTtl: 3600 } as AuthConfig;
const make = (indexer: boolean, contractId = "C1") =>
  createApp({ db, chain: { getEscrow: async () => null }, auth, contractId, allowedOrigins: [], indexer });

beforeAll(async () => { db = await openDb(); });
afterAll(() => db.close());
beforeEach(async () => {
  await db.query("TRUNCATE indexer_state, indexed_events, indexed_escrows");
  const add = (id: number, client: string, freelancer: string, arbiter: string | null, status: string, contract = "C1") =>
    db.query("INSERT INTO indexed_escrows (contract_id, escrow_id, client, freelancer, arbiter, status) VALUES ($1,$2,$3,$4,$5,$6)", [contract, id, client, freelancer, arbiter, status]);
  await add(1, A, B, null, "Completed");
  await add(2, B, A, C, "Funded");
  await add(3, B, C, null, "Funded");
  await add(4, A, B, null, "Funded", "OTHER");
  await db.query("INSERT INTO indexer_state (contract_id, cursor, ledger) VALUES ('C1', 'x', 777)");
  await db.query(
    "INSERT INTO indexed_events (contract_id, event_id, escrow_id, type, ledger, at, tx_hash, data) VALUES ('C1','e2',1,'escrow_funded',20,now(),'t2','{\"amount\":\"5\"}'), ('C1','e1',1,'escrow_created',10,now(),'t1','{}'), ('C1','e9',2,'escrow_created',30,now(),'t9','{}')",
  );
});

describe("GET /indexer/escrows", () => {
  it("lists the escrows a party is in, any role, newest first, for this contract only", async () => {
    const res = await make(true).request(`/indexer/escrows?party=${A}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { indexedLedger: number; escrows: { id: number; status: string; arbiter: string | null }[] };
    expect(body.indexedLedger).toBe(777);
    expect((body as unknown as { newestIndexedId: number }).newestIndexedId).toBe(3);
    expect(body.escrows.map((e) => e.id)).toEqual([2, 1]);
    expect(body.escrows[0]).toMatchObject({ status: "Funded", arbiter: C });
  });

  it("finds an escrow where the party is only the arbiter", async () => {
    const body = (await (await make(true).request(`/indexer/escrows?party=${C}`)).json()) as { escrows: { id: number }[] };
    expect(body.escrows.map((e) => e.id)).toEqual([3, 2]);
  });

  it("finds an escrow where the party is only an extra approver, and lists the approvers", async () => {
    const approver = Keypair.random().publicKey();
    await db.query("UPDATE indexed_escrows SET approvers = ARRAY[$1] WHERE contract_id = 'C1' AND escrow_id = 1", [approver]);
    const body = (await (await make(true).request(`/indexer/escrows?party=${approver}`)).json()) as { escrows: { id: number; approvers: string[] }[] };
    expect(body.escrows).toEqual([expect.objectContaining({ id: 1, approvers: [approver] })]);
  });

  it("honours the limit", async () => {
    const body = (await (await make(true).request(`/indexer/escrows?party=${A}&limit=1`)).json()) as { escrows: unknown[] };
    expect(body.escrows).toHaveLength(1);
  });

  it("refuses a missing or malformed party", async () => {
    expect((await make(true).request("/indexer/escrows")).status).toBe(400);
    expect((await make(true).request("/indexer/escrows?party=x' OR 1=1 --")).status).toBe(400);
  });

  it("says so when the indexer is off", async () => {
    expect((await make(false).request(`/indexer/escrows?party=${A}`)).status).toBe(503);
  });
});

describe("GET /indexer/escrows/:id/events", () => {
  it("returns the stored history oldest first", async () => {
    const res = await make(true).request("/indexer/escrows/1/events");
    const body = (await res.json()) as { events: { id: string; type: string; data: unknown; ledger: number }[] };
    expect(body.events.map((e) => [e.type, e.ledger])).toEqual([["escrow_created", 10], ["escrow_funded", 20]]);
    expect(body.events[1].data).toEqual({ amount: "5" });
  });

  it("returns nothing for another contract's escrow ids, and rejects a bad id", async () => {
    const other = (await (await make(true, "OTHER").request("/indexer/escrows/1/events")).json()) as { events: unknown[] };
    expect(other.events).toEqual([]);
    expect((await make(true).request("/indexer/escrows/abc/events")).status).toBe(400);
    expect((await make(false).request("/indexer/escrows/1/events")).status).toBe(503);
  });
});
