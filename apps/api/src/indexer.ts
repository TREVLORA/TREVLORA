import type { rpc } from "@stellar/stellar-sdk";
import { fetchContractEvents, type ContractEventsPage } from "@trevlora/sdk";
import type { ChainReader } from "./chain.js";
import type { Db } from "./db.js";

/** Where the indexer reads events from. The real one is Stellar RPC; tests fake it. */
export interface EventSource {
  /** The next page of the contract's events, after `from`. */
  page(from: { cursor: string } | { startLedger: number }): Promise<ContractEventsPage>;
  /** The oldest ledger the node still has. A first run starts there. */
  oldestLedger(): Promise<number>;
}

export function rpcEventSource(server: rpc.Server, contractId: string): EventSource {
  return {
    page: (from) => fetchContractEvents(server, contractId, from),
    oldestLedger: async () => (await server.getHealth()).oldestLedger,
  };
}

/** Event data holds bigints and byte arrays, which JSON cannot carry. Amounts become decimal strings, bytes become hex. */
export function jsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return Buffer.from(value).toString("hex");
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonSafe(v)]));
  }
  return value;
}

export interface IndexDeps {
  db: Db;
  source: EventSource;
  chain: ChainReader;
  contractId: string;
  /** Most pages to read in one run, so a long backlog cannot hold the run forever. Default 20. */
  maxPages?: number;
}

export interface IndexResult {
  events: number;
  escrows: number;
  /** True when it reached the newest ledger. False means more is waiting for the next run. */
  caughtUp: boolean;
}

/**
 * Read new events, store them, and refresh the stored parties and status of every escrow they
 * touched. Safe to run again and from two instances at once: events are keyed by their RPC id and
 * the cursor only moves forward after a page is fully stored. If the chain cannot be read for an
 * escrow the run throws before saving the cursor, and the next run reads that page again.
 */
export async function indexOnce({ db, source, chain, contractId, maxPages = 20 }: IndexDeps): Promise<IndexResult> {
  const state = await db.query<{ cursor: string }>("SELECT cursor FROM indexer_state WHERE contract_id = $1", [contractId]);
  let from: { cursor: string } | { startLedger: number } = state[0]
    ? { cursor: state[0].cursor }
    : { startLedger: await source.oldestLedger() };

  let events = 0;
  let escrows = 0;
  let caughtUp = false;
  for (let i = 0; i < maxPages && !caughtUp; i++) {
    const page = await source.page(from);
    const touched = new Set<bigint>();
    for (const e of page.events) {
      await db.query(
        `INSERT INTO indexed_events (contract_id, event_id, escrow_id, type, ledger, at, tx_hash, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) ON CONFLICT DO NOTHING`,
        [contractId, e.id, e.escrowId.toString(), e.type, e.ledger, e.at.toISOString(), e.txHash, JSON.stringify(jsonSafe(e.data))],
      );
      touched.add(e.escrowId);
      events++;
    }
    for (const id of touched) {
      const escrow = await chain.getEscrow(id);
      if (!escrow) continue;
      await db.query(
        `INSERT INTO indexed_escrows (contract_id, escrow_id, client, freelancer, arbiter, status, approvers, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (contract_id, escrow_id) DO UPDATE
           SET client = $3, freelancer = $4, arbiter = $5, status = $6, approvers = $7, updated_at = now()`,
        [contractId, id.toString(), escrow.client, escrow.freelancer, escrow.arbiter ?? null, escrow.status, escrow.approvers ?? []],
      );
      escrows++;
    }
    await db.query(
      `INSERT INTO indexer_state (contract_id, cursor, ledger) VALUES ($1, $2, $3)
       ON CONFLICT (contract_id) DO UPDATE SET cursor = $2, ledger = $3, updated_at = now()`,
      [contractId, page.cursor, page.latestLedger],
    );
    from = { cursor: page.cursor };
    caughtUp = page.caughtUp;
  }
  return { events, escrows, caughtUp };
}

/** Run the indexer now and then every `everyMs`, never two runs at once. 0 turns it off. */
export function scheduleIndexer(
  deps: IndexDeps,
  everyMs: number,
  log: (level: "info" | "error", message: string, fields?: Record<string, unknown>) => void = () => {},
): () => void {
  if (everyMs <= 0) return () => {};
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await indexOnce(deps);
      if (r.events > 0) log("info", "Indexer stored events", { ...r });
    } catch (e) {
      log("error", "Indexer run failed", { error: (e as Error).message });
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(run, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
