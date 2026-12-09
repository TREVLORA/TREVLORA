/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { nativeToScVal, type rpc } from "@stellar/stellar-sdk";
import { fetchEscrowEvents, type EscrowCreatedData } from "./events.js";

const sym = (s: string) => nativeToScVal(s, { type: "symbol" });

/** Event data as the contract emits it: symbol keys, u32 milestone, i128 amounts. */
const body = (data: Record<string, unknown>) =>
  nativeToScVal(data, {
    type: {
      milestone: ["symbol", "u32"],
      amount: ["symbol", "i128"],
      client: ["symbol", "string"],
      total_amount: ["symbol", "i128"],
      arbiter: ["symbol", "string"],
      review_period: ["symbol", "u64"],
      terms_hash: ["symbol", "bytes"],
    },
  });

function raw(type: string, ledger: number, data: Record<string, unknown> = {}, extra: object = {}) {
  return {
    topic: [sym(type), nativeToScVal(1n, { type: "u64" })],
    value: body(data),
    ledger,
    ledgerClosedAt: "2027-01-10T12:00:00Z",
    txHash: `tx${ledger}`,
    id: `id${ledger}`,
    ...extra,
  };
}

/** Cursors are "<toid>-<index>", with the ledger in the toid's high 32 bits. */
const cursorAt = (ledger: number) => `${BigInt(ledger) << 32n}-0`;

function fakeServer(pages: object[], health = { oldestLedger: 100, latestLedger: 1000 }) {
  const getEvents = vi.fn(async (_request?: Record<string, any>) => pages.shift());
  const server = { getHealth: async () => health, getEvents } as unknown as rpc.Server;
  return { server, getEvents };
}

describe("fetchEscrowEvents", () => {
  it("decodes event types, ids and data", async () => {
    const { server } = fakeServer([
      { events: [raw("milestone_released", 500, { milestone: 1, amount: 2000n })], cursor: cursorAt(1000), latestLedger: 1000 },
    ]);
    const [e] = await fetchEscrowEvents(server, "CONTRACT", 1n);
    expect(e.type).toBe("milestone_released");
    expect(e.escrowId).toBe(1n);
    expect(e.data).toEqual({ milestone: 1, amount: 2000n });
    expect(e.ledger).toBe(500);
    expect(e.txHash).toBe("tx500");
    expect(e.at).toEqual(new Date("2027-01-10T12:00:00Z"));
  });

  it("decodes the arbiter, review period and terms hash of escrow_created", async () => {
    const hash = new Uint8Array(32).fill(7);
    const { server } = fakeServer([
      {
        events: [raw("escrow_created", 5, { client: "GC", total_amount: 100n, arbiter: "GA", review_period: 86400n, terms_hash: hash })],
        cursor: cursorAt(1000),
        latestLedger: 1000,
      },
    ]);
    const [e] = await fetchEscrowEvents(server, "CONTRACT", 1n);
    const d = e.data as unknown as EscrowCreatedData;
    expect(d.arbiter).toBe("GA");
    expect(d.review_period).toBe(86400n);
    expect(Array.from(d.terms_hash!)).toEqual(Array.from(hash));
  });

  it("ignores events from failed contract calls but keeps ones without the flag", async () => {
    const { server } = fakeServer([
      {
        events: [
          raw("milestone_released", 1, {}, { inSuccessfulContractCall: false }),
          raw("escrow_funded", 2, {}, { inSuccessfulContractCall: true }),
          raw("escrow_created", 3), // newer RPCs omit the flag entirely
        ],
        cursor: cursorAt(1000),
        latestLedger: 1000,
      },
    ]);
    const events = await fetchEscrowEvents(server, "CONTRACT", 1n);
    expect(events.map((e) => e.type)).toEqual(["escrow_funded", "escrow_created"]);
  });

  it("keeps paging through empty pages until the cursor reaches the latest ledger", async () => {
    const { server, getEvents } = fakeServer([
      { events: [], cursor: cursorAt(300), latestLedger: 1000 },
      { events: [], cursor: cursorAt(700), latestLedger: 1000 },
      { events: [raw("escrow_completed", 900)], cursor: cursorAt(1000), latestLedger: 1000 },
    ]);
    const events = await fetchEscrowEvents(server, "CONTRACT", 1n);
    expect(events.map((e) => e.type)).toEqual(["escrow_completed"]);
    expect(getEvents).toHaveBeenCalledTimes(3);
  });

  it("stops after maxPages even if the cursor never advances", async () => {
    const stuck = () => ({ events: [], cursor: cursorAt(10), latestLedger: 1000 });
    const { server, getEvents } = fakeServer(Array.from({ length: 10 }, stuck));
    await fetchEscrowEvents(server, "CONTRACT", 1n, { maxPages: 3 });
    expect(getEvents).toHaveBeenCalledTimes(4); // the first request plus three more
  });

  it("starts at the oldest retained ledger by default", async () => {
    const { server, getEvents } = fakeServer([{ events: [], cursor: cursorAt(1000), latestLedger: 1000 }]);
    await fetchEscrowEvents(server, "CONTRACT", 1n);
    expect(getEvents.mock.calls[0][0]).toMatchObject({ startLedger: 100, limit: 200 });
  });

  it("starts near the creation time when `since` is given, never before the oldest ledger", async () => {
    const now = Math.floor(Date.now() / 1000);
    const recent = fakeServer([{ events: [], cursor: cursorAt(1000), latestLedger: 1000 }]);
    await fetchEscrowEvents(recent.server, "CONTRACT", 1n, { since: now - 500 });
    // ~100 ledgers back at 5 s each, plus a 100-ledger safety margin
    const start = recent.getEvents.mock.calls[0][0]!.startLedger;
    expect(start).toBeGreaterThanOrEqual(1000 - 100 - 100 - 2);
    expect(start).toBeLessThanOrEqual(1000 - 100 - 100 + 2);

    const old = fakeServer([{ events: [], cursor: cursorAt(1000), latestLedger: 1000 }]);
    await fetchEscrowEvents(old.server, "CONTRACT", 1n, { since: now - 10_000_000 });
    expect(old.getEvents.mock.calls[0][0]!.startLedger).toBe(100);
  });

  it("filters by contract and escrow id", async () => {
    const { server, getEvents } = fakeServer([{ events: [], cursor: cursorAt(1000), latestLedger: 1000 }]);
    await fetchEscrowEvents(server, "CABC", 7n);
    const [filter] = getEvents.mock.calls[0][0]!.filters;
    expect(filter.type).toBe("contract");
    expect(filter.contractIds).toEqual(["CABC"]);
    expect(filter.topics[0][0]).toBe("*");
    expect(filter.topics[0][1]).toBe(nativeToScVal(7n, { type: "u64" }).toXDR("base64"));
  });
});
