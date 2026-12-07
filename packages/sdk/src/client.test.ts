/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { Buffer } from "buffer";
import { Trevlora, TrevloraError } from "./index.js";
import { EscrowStatus, MilestoneStatus } from "./generated.js";

const CONTRACT = "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE";
const CLIENT = "GCLIENT";
const FREELANCER = "GFREELANCER";

/** What the generated bindings return for get_escrow (amounts in 7-decimal base units). */
function rawEscrow(over: Record<string, unknown> = {}) {
  return {
    id: 4n, client: CLIENT, freelancer: FREELANCER, arbiter: undefined, token: "CTOKEN",
    terms_hash: Buffer.alloc(32, 0xab), review_period: 604_800n,
    total_amount: 3_000_000_000n, funded_amount: 3_000_000_000n,
    released_amount: 1_000_000_000n, refunded_amount: 0n,
    status: EscrowStatus.Funded, created_at: 1_800_000_000n,
    milestones: [
      { title: "Design", amount: 1_000_000_000n, deadline: 0n, status: MilestoneStatus.Released,
        submission: Buffer.alloc(32, 1), submitted_at: 1_800_000_100n, disputed_by: undefined },
      { title: "Build", amount: 2_000_000_000n, deadline: 1_900_000_000n, status: MilestoneStatus.Pending,
        submission: undefined, submitted_at: 0n, disputed_by: undefined },
    ],
    ...over,
  };
}

const ok = (value: unknown) => ({ result: { isErr: () => false, unwrap: () => value, unwrapErr: () => undefined } });
const err = (message: string) => ({ result: { isErr: () => true, unwrap: () => undefined, unwrapErr: () => ({ message }) } });

function client(stub: Record<string, unknown>) {
  const t = new Trevlora({ contractId: CONTRACT, publicKey: CLIENT });
  Object.assign(t.contract as any, stub);
  return t;
}

describe("getEscrow", () => {
  it("turns raw contract data into a friendly view", async () => {
    const t = client({ get_escrow: async () => ok(rawEscrow()) });
    const e = await t.getEscrow(4);
    expect(e).toMatchObject({
      id: 4n, client: CLIENT, freelancer: FREELANCER, arbiter: null, token: "CTOKEN",
      termsHash: "ab".repeat(32), reviewPeriod: 604_800,
      totalAmount: "300", fundedAmount: "300", releasedAmount: "100", refundedAmount: "0", remainingAmount: "200",
      status: "Funded",
    });
    expect(e.createdAt).toEqual(new Date(1_800_000_000_000));
    expect(e.milestones[0]).toMatchObject({
      index: 0, title: "Design", amount: "100", deadline: null, status: "Released",
      submission: "01".repeat(32), submittedAt: new Date(1_800_000_100_000), disputedBy: null,
    });
    expect(e.milestones[1]).toMatchObject({
      index: 1, amount: "200", deadline: new Date(1_900_000_000_000), status: "Pending", submission: null, submittedAt: null,
    });
  });
});

describe("getEscrow errors", () => {
  it("turns a contract error into a TrevloraError with a code", async () => {
    const t = client({ get_escrow: async () => err("EscrowNotFound") });
    await expect(t.getEscrow(99)).rejects.toMatchObject({ name: "TrevloraError", code: "EscrowNotFound" });
  });
  it("keeps unknown failures as TransactionFailed", async () => {
    const t = client({ get_escrow: async () => err("something odd") });
    const e = await t.getEscrow(1).catch((x) => x);
    expect(e).toBeInstanceOf(TrevloraError);
    expect(e.code).toBe("TransactionFailed");
    expect(e.message).toBe("something odd");
  });
});

describe("escrowCount and listEscrows", () => {
  const fake = (parties: Record<number, [string, string, string | undefined]>) => {
    const t = client({ escrow_count: async () => ({ result: Object.keys(parties).length }) });
    vi.spyOn(t, "getEscrow").mockImplementation(async (id) => {
      const [c, f, a] = parties[Number(id)];
      return { id: BigInt(id), client: c, freelancer: f, arbiter: a ?? null } as any;
    });
    return t;
  };

  it("reads the count", async () => {
    expect(await fake({ 1: ["A", "B", undefined] }).escrowCount()).toBe(1);
  });
  it("lists newest first", async () => {
    const t = fake({ 1: ["A", "B", undefined], 2: ["A", "B", undefined], 3: ["A", "B", undefined] });
    expect((await t.listEscrows()).map((e) => e.id)).toEqual([3n, 2n, 1n]);
  });
  it("filters by any role", async () => {
    const t = fake({ 1: ["A", "B", undefined], 2: ["C", "D", "A"], 3: ["E", "A", undefined], 4: ["E", "F", undefined] });
    expect((await t.listEscrows({ party: "A" })).map((e) => e.id)).toEqual([3n, 2n, 1n]);
    expect(await t.listEscrows({ party: "Z" })).toEqual([]);
  });
  it("honours the limit", async () => {
    const parties = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, ["A", "B", undefined]]));
    const t = fake(parties as any);
    const out = await t.listEscrows({ limit: 3 });
    expect(out.map((e) => e.id)).toEqual([20n, 19n, 18n]);
  });
  it("returns an empty list when there are no escrows", async () => {
    expect(await fake({}).listEscrows()).toEqual([]);
  });
});
