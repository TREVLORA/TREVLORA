import type { EscrowView, IndexedEscrow } from "@trevlora/sdk";

interface Reader {
  listEscrowsReport(opts: { party?: string; ids?: number[]; fresh?: boolean }): Promise<{ escrows: EscrowView[]; skipped: number[] }>;
  escrowCount(): Promise<number>;
}
interface Indexer {
  indexedEscrows(party: string): Promise<{ escrows: IndexedEscrow[]; indexedLedger: number | null; newestIndexedId: number }>;
}

/**
 * The escrows a wallet is part of. When the document service runs an indexer, ask it which escrows
 * to read and read only those from the chain, so the page needs a handful of reads instead of one
 * per escrow ever created. If the indexer is off, unreachable or has not started, scan the chain as
 * before. The chain stays the source of every value shown: the index only says which ids to read.
 */
export async function loadEscrowList(
  chain: Reader,
  docs: Indexer | null,
  party: string,
): Promise<{ escrows: EscrowView[]; skipped: number[]; source: "indexer" | "chain" }> {
  if (docs) {
    try {
      const { escrows, indexedLedger, newestIndexedId } = await docs.indexedEscrows(party);
      // A null ledger means the indexer has not read anything yet, so an empty list proves nothing.
      if (indexedLedger !== null) {
        // Escrows made since the indexer last looked (it polls every few seconds) are not in its list yet.
        // Read those straight from the chain, so a new escrow shows up at once.
        const count = await chain.escrowCount();
        const recent = Array.from({ length: Math.max(0, count - newestIndexedId) }, (_, i) => newestIndexedId + 1 + i);
        const report = await chain.listEscrowsReport({ party, fresh: true, ids: [...escrows.map((e) => e.id), ...recent] });
        return { ...report, source: "indexer" };
      }
    } catch {
      // Fall through to the chain scan. The index is a shortcut, never a requirement.
    }
  }
  return { ...(await chain.listEscrowsReport({ party, fresh: true })), source: "chain" };
}
