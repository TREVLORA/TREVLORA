import { describe, expect, it, vi } from "vitest";
import type { EscrowView, IndexedEscrow } from "@trevlora/sdk";
import { loadEscrowList } from "./escrow-list";

const view = (id: number) => ({ id: BigInt(id) }) as EscrowView;
const reader = (count = 0) => ({ escrowCount: vi.fn(async () => count), listEscrowsReport: vi.fn(async (o: { ids?: number[] }) => ({ escrows: (o.ids ?? [9, 8]).map(view), skipped: [] })) });
const indexed = (ids: number[], ledger: number | null = 5, newest = Math.max(0, ...ids)) => ({
  indexedEscrows: vi.fn(async () => ({ escrows: ids.map((id) => ({ id }) as IndexedEscrow), indexedLedger: ledger, newestIndexedId: newest })),
});

describe("loadEscrowList", () => {
  it("reads only the indexed ids from the chain", async () => {
    const chain = reader(4);
    const out = await loadEscrowList(chain, indexed([4, 2]), "GA");
    expect(chain.listEscrowsReport).toHaveBeenCalledWith({ party: "GA", fresh: true, ids: [4, 2] });
    expect(out.source).toBe("indexer");
    expect(out.escrows.map((e) => e.id)).toEqual([4n, 2n]);
  });

  it("also reads escrows newer than anything the indexer has seen", async () => {
    const chain = reader(7);
    await loadEscrowList(chain, indexed([4, 2], 5, 5), "GA");
    expect(chain.listEscrowsReport).toHaveBeenCalledWith({ party: "GA", fresh: true, ids: [4, 2, 6, 7] });
  });

  it("trusts an empty answer from an indexer that has read the chain", async () => {
    const chain = reader();
    const out = await loadEscrowList(chain, indexed([]), "GA");
    expect(out.source).toBe("indexer");
    expect(out.escrows).toEqual([]);
  });

  it("scans the chain when the indexer has not started, fails, or there is no service", async () => {
    for (const docs of [
      indexed([1], null),
      { indexedEscrows: vi.fn(async () => { throw new Error("503"); }) },
      null,
    ]) {
      const chain = reader();
      const out = await loadEscrowList(chain, docs, "GA");
      expect(chain.listEscrowsReport).toHaveBeenCalledWith({ party: "GA", fresh: true });
      expect(out.source).toBe("chain");
    }
  });
});
