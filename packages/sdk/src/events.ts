import { nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";

/** Event names emitted by the escrow contract (see contracts/escrow/src/events.rs). */
export type EscrowEventType =
  | "escrow_created"
  | "escrow_funded"
  | "approvers_set"
  | "approval_recorded"
  | "milestone_submitted"
  | "submission_rejected"
  | "milestone_auto_approved"
  | "milestone_released"
  | "milestone_refunded"
  | "dispute_raised"
  | "dispute_resolved"
  | "escrow_completed"
  | "escrow_cancelled";

/**
 * The data of an `escrow_created` event. The last three fields exist only on escrows made after
 * the contract added them, so an older escrow's event has them `undefined`.
 */
export interface EscrowCreatedData {
  client: string;
  freelancer: string;
  token: string;
  /** Raw base units. */
  total_amount: bigint;
  /** `null` or `undefined` when the escrow has no arbiter. */
  arbiter?: string | null;
  /** Seconds. 0 means the client's silence never triggers auto-approval. */
  review_period?: bigint;
  /** SHA-256 of the agreement text. */
  terms_hash?: Uint8Array;
}

export interface EscrowEvent {
  type: EscrowEventType;
  escrowId: bigint;
  /** Decoded event body, e.g. `{ milestone: 0, amount: 1000000000n }`. Amounts are raw base units. */
  data: Record<string, unknown>;
  ledger: number;
  at: Date;
  txHash: string;
  id: string;
}

/**
 * Read an escrow's events from Stellar RPC, oldest first.
 *
 * RPC nodes only keep recent history (about 7 days on public Testnet), so
 * older events need an indexer. The current state is always available via
 * `getEscrow`.
 */
export async function fetchEscrowEvents(
  server: rpc.Server,
  contractId: string,
  escrowId: bigint,
  opts: {
    /** Unix seconds; skip ledgers closed before this (e.g. the escrow's `createdAt`). */
    since?: number;
    maxPages?: number;
  } = {},
): Promise<EscrowEvent[]> {
  const health = await server.getHealth();
  let startLedger = health.oldestLedger;
  if (opts.since) {
    // Ledgers close every ~5-6s; assuming 5s overestimates the distance, so we start early enough.
    const secondsAgo = Math.max(0, Math.floor(Date.now() / 1000) - opts.since);
    startLedger = Math.max(health.oldestLedger, health.latestLedger - Math.ceil(secondsAgo / 5) - 100);
  }

  const idTopic = nativeToScVal(escrowId, { type: "u64" }).toXDR("base64");
  const filters: rpc.Api.EventFilter[] = [
    { type: "contract", contractIds: [contractId], topics: [["*", idTopic]] },
  ];

  const out: EscrowEvent[] = [];
  // RPC scans a bounded ledger range per request and may return an empty page
  // with a cursor, so keep paging until the cursor passes the latest ledger.
  let page = await server.getEvents({ startLedger, filters, limit: 200 });
  for (let i = 0; i < (opts.maxPages ?? 30); i++) {
    for (const e of page.events) {
      // Newer RPCs only return successful events and omit this flag.
      if (e.inSuccessfulContractCall === false) continue;
      out.push({
        type: scValToNative(e.topic[0]) as EscrowEventType,
        escrowId,
        data: (scValToNative(e.value) ?? {}) as Record<string, unknown>,
        ledger: e.ledger,
        at: new Date(e.ledgerClosedAt),
        txHash: e.txHash,
        id: e.id,
      });
    }
    if (page.events.length < 200 && cursorLedger(page.cursor) >= page.latestLedger) break;
    page = await server.getEvents({ cursor: page.cursor, filters, limit: 200 });
  }
  return out;
}

/** Cursors are "<toid>-<index>"; the ledger is the toid's high 32 bits. */
function cursorLedger(cursor: string): number {
  try {
    return Number(BigInt(cursor.split("-")[0]) >> 32n);
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

/** One page of a contract's events, for an indexer that follows the whole contract. */
export interface ContractEventsPage {
  /** Escrow events, oldest first. Events whose second topic is not an escrow id (admin and allowlist events) are left out. */
  events: EscrowEvent[];
  /** Pass this back as `cursor` to continue after this page. */
  cursor: string;
  /** The newest ledger the RPC node had when it answered. */
  latestLedger: number;
  /** True when this page reached the newest ledger, so there is nothing more to read yet. */
  caughtUp: boolean;
}

/**
 * Read the next page of every escrow event the contract emitted, oldest first. Start with
 * `{ startLedger }` (the RPC node's `oldestLedger` is the earliest possible) and then pass the
 * returned `cursor` each time. RPC only keeps about 7 days, so a first run cannot see older events.
 */
export async function fetchContractEvents(
  server: rpc.Server,
  contractId: string,
  from: { cursor: string } | { startLedger: number },
  limit = 200,
): Promise<ContractEventsPage> {
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contractId] }];
  const page = await server.getEvents({ ...from, filters, limit });
  const events: EscrowEvent[] = [];
  for (const e of page.events) {
    if (e.inSuccessfulContractCall === false) continue;
    let id: unknown;
    try {
      id = e.topic[1] ? scValToNative(e.topic[1]) : undefined;
    } catch {
      continue;
    }
    if (typeof id !== "bigint") continue;
    events.push({
      type: scValToNative(e.topic[0]) as EscrowEventType,
      escrowId: id,
      data: (scValToNative(e.value) ?? {}) as Record<string, unknown>,
      ledger: e.ledger,
      at: new Date(e.ledgerClosedAt),
      txHash: e.txHash,
      id: e.id,
    });
  }
  return {
    events,
    cursor: page.cursor,
    latestLedger: page.latestLedger,
    caughtUp: page.events.length < limit && cursorLedger(page.cursor) >= page.latestLedger,
  };
}
