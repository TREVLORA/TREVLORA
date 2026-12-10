/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { Buffer } from "buffer";
import { AssembledTransaction, SentTransaction } from "@stellar/stellar-sdk/contract";
import { ERROR_MESSAGES, Trevlora, TrevloraError } from "./index.js";
import { errorMessage, LIST_CACHE_MS } from "./client.js";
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
    status: EscrowStatus.Funded, created_at: 1_800_000_000n, last_activity: 1_800_000_050n, approvers: [], approval_threshold: 1,
    milestones: [
      { title: "Design", amount: 1_000_000_000n, deadline: 0n, status: MilestoneStatus.Released,
        submission: Buffer.alloc(32, 1), submitted_at: 1_800_000_100n, disputed_by: undefined, disputed_at: 0n, approvals: [] },
      { title: "Build", amount: 2_000_000_000n, deadline: 1_900_000_000n, status: MilestoneStatus.Pending,
        submission: undefined, submitted_at: 0n, disputed_by: undefined, disputed_at: 0n, approvals: [] },
    ],
    ...over,
  };
}

const ok = (value: unknown) => ({ result: { isErr: () => false, unwrap: () => value, unwrapErr: () => undefined } });
const err = (message: string) => ({ result: { isErr: () => true, unwrap: () => undefined, unwrapErr: () => ({ message }) } });

function client(stub: Record<string, unknown>) {
  const t = new Trevlora({ contractId: CONTRACT, publicKey: CLIENT });
  Object.assign(t.contract as any, stub);
  Object.assign((t as any).reader, stub); // views go through the reader
  (t as any).fetchDecimals = async () => 7; // the token contract is not reachable in unit tests
  return t;
}

describe("multi-party approvals", () => {
  const APPROVER = "GAPPROVERAPPROVERAPPROVERAPPROVERAPPROVERAPPROVERAPPROVER";
  it("shows the approvers, the threshold and who has approved", async () => {
    const raw = rawEscrow({ approvers: [APPROVER], approval_threshold: 2 });
    raw.milestones[1] = { ...raw.milestones[1], status: MilestoneStatus.Submitted, approvals: [CLIENT] } as any;
    const e = await client({ get_escrow: async () => ok(raw) }).getEscrow(4);
    expect(e.approvers).toEqual([APPROVER]);
    expect(e.approvalThreshold).toBe(2);
    expect(e.milestones[1].approvals).toEqual([CLIENT]);
    expect(e.milestones[0].approvals).toEqual([]);
  });
  it("sends the approvers and the threshold", async () => {
    const set_approvers = vi.fn(async () => ({}));
    const t = client({ set_approvers });
    (t as any).send = async () => ({ value: undefined });
    await t.setApprovers(4, [APPROVER], 2);
    expect(set_approvers).toHaveBeenCalledWith({ escrow_id: 4n, approvers: [APPROVER], threshold: 2 });
  });
  it("co-approves as the connected account, naming the delivery reviewed", async () => {
    const co_approve_milestone = vi.fn(async () => ({}));
    const t = client({ co_approve_milestone });
    (t as any).send = async () => ({ value: undefined });
    await t.coApproveMilestone(4, 1, "ab".repeat(32));
    expect(co_approve_milestone).toHaveBeenCalledWith({
      escrow_id: 4n, milestone: 1, approver: CLIENT, expected_submission: Buffer.alloc(32, 0xab),
    });
  });
});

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

describe("reading without an account", () => {
  it("does not attach the connected wallet to reads, so an unfunded account can still list escrows", () => {
    const t = new Trevlora({ contractId: CONTRACT, publicKey: CLIENT });
    expect((t.contract as any).options.publicKey).toBe(CLIENT); // writes are signed by the wallet
    expect((t as any).reader.options.publicKey).toBeUndefined(); // views need no account
  });

  it("reuses one client when no wallet is connected", () => {
    const t = new Trevlora({ contractId: CONTRACT });
    expect((t as any).reader).toBe(t.contract);
  });
});

describe("token decimals", () => {
  it("reads 6-decimal amounts correctly", async () => {
    const t = client({ get_escrow: async () => ok(rawEscrow({ total_amount: 3_000_000n, funded_amount: 3_000_000n, released_amount: 1_000_000n,
      milestones: [{ title: "A", amount: 3_000_000n, deadline: 0n, status: MilestoneStatus.Pending, submission: undefined, submitted_at: 0n, disputed_by: undefined, disputed_at: 0n, approvals: [] }] })) });
    (t as any).fetchDecimals = async () => 6;
    const e = await t.getEscrow(4);
    expect(e.totalAmount).toBe("3");
    expect(e.remainingAmount).toBe("2");
    expect(e.milestones[0].amount).toBe("3");
    expect(t.format(1_500_000n, "CTOKEN")).toBe("1.5");
  });
  it("converts a 6-decimal amount to base units when creating", async () => {
    const create = vi.fn(async () => sentTx(1n));
    const t = client({ create_escrow: create });
    (t as any).fetchDecimals = async () => 6;
    await t.createEscrow({ freelancer: FREELANCER, token: "CTOKEN", terms: "x", milestones: [{ title: "A", amount: "2.5" }] });
    expect((create.mock.calls[0] as any)[0].milestones[0].amount).toBe(2_500_000n);
    await expect(
      t.createEscrow({ freelancer: FREELANCER, token: "CTOKEN", terms: "x", milestones: [{ title: "A", amount: "2.1234567" }] }),
    ).rejects.toThrow(/more than 6 decimal/);
  });
  it("reads each token once and remembers it", async () => {
    const t = client({});
    const fetch = vi.fn(async () => 6);
    (t as any).fetchDecimals = fetch;
    await t.tokenDecimals("CTOKEN");
    await t.tokenDecimals("CTOKEN");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("refuses a token whose decimals can't be read, and does not cache the failure", async () => {
    const t = client({});
    const fetch = vi.fn().mockRejectedValueOnce(new Error("rpc down")).mockResolvedValueOnce(7);
    (t as any).fetchDecimals = fetch;
    await expect(t.tokenDecimals("CTOKEN")).rejects.toMatchObject({ code: "TokenDecimalsUnreadable" });
    expect(await t.tokenDecimals("CTOKEN")).toBe(7);
  });
  it("lets an explicit decimals option override the token", async () => {
    const t = new Trevlora({ contractId: CONTRACT, publicKey: CLIENT, decimals: 4 });
    expect(await t.tokenDecimals("CANY")).toBe(4);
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
  it("reads only the given ids, newest first, without scanning", async () => {
    const t = fake({ 1: ["A", "B", undefined], 2: ["A", "B", undefined], 3: ["A", "B", undefined] });
    const count = vi.spyOn(t, "escrowCount");
    expect((await t.listEscrows({ ids: [1, 3, 3] })).map((e) => e.id)).toEqual([3n, 1n]);
    expect(count).not.toHaveBeenCalled();
    expect(await t.listEscrows({ ids: [] })).toEqual([]);
  });
  it("honours the limit", async () => {
    const parties = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, ["A", "B", undefined]]));
    const t = fake(parties as any);
    const out = await t.listEscrows({ limit: 3 });
    expect(out.map((e) => e.id)).toEqual([20n, 19n, 18n]);
  });
  it("keeps each escrow it read for a few seconds, and `fresh` reads again", async () => {
    const t = fake({ 1: ["A", "B", undefined], 2: ["A", "B", undefined] });
    const read = t.getEscrow as any;
    await t.listEscrows();
    await t.listEscrows();
    expect(read).toHaveBeenCalledTimes(2);
    await t.listEscrows({ fresh: true });
    expect(read).toHaveBeenCalledTimes(4);
  });
  it("reads again once the cached escrows are old", async () => {
    const t = fake({ 1: ["A", "B", undefined] });
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000);
    await t.listEscrows();
    now.mockReturnValue(1_000 + LIST_CACHE_MS - 1);
    await t.listEscrows();
    expect(t.getEscrow).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000 + LIST_CACHE_MS);
    await t.listEscrows();
    expect(t.getEscrow).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
  it("does not cache an escrow that failed to read", async () => {
    const t = fake({ 1: ["A", "B", undefined], 2: ["A", "B", undefined] });
    const real = (t.getEscrow as any).getMockImplementation();
    let broken = true;
    vi.spyOn(t, "getEscrow").mockImplementation(async (id) => {
      if (Number(id) === 2 && broken) throw new Error("bad entry");
      return real(id);
    });
    expect((await t.listEscrowsReport()).skipped).toEqual([2]);
    broken = false;
    expect((await t.listEscrowsReport()).skipped).toEqual([]);
  });
  it("skips an escrow that cannot be read and reports it", async () => {
    const t = fake({ 1: ["A", "B", undefined], 2: ["A", "B", undefined], 3: ["A", "B", undefined] });
    const real = (t.getEscrow as any).getMockImplementation();
    vi.spyOn(t, "getEscrow").mockImplementation(async (id) => {
      if (Number(id) === 2) throw new Error("bad entry");
      return real(id);
    });
    expect((await t.listEscrows()).map((e) => e.id)).toEqual([3n, 1n]);
    const r = await t.listEscrowsReport();
    expect(r.skipped).toEqual([2]);
    expect(r.escrows.map((e) => e.id)).toEqual([3n, 1n]);
  });
  it("throws when every read fails, instead of looking empty", async () => {
    const t = fake({ 1: ["A", "B", undefined] });
    vi.spyOn(t, "getEscrow").mockRejectedValue(new Error("network down"));
    await expect(t.listEscrows()).rejects.toThrow("network down");
  });
  it("does not read older pages once the limit is met", async () => {
    const parties = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, ["A", "B", undefined]]));
    const t = fake(parties as any);
    await t.listEscrows({ limit: 3 });
    expect((t.getEscrow as any).mock.calls.length).toBe(8);
  });
  it("returns an empty list when there are no escrows", async () => {
    expect(await fake({}).listEscrows()).toEqual([]);
  });
});

/** A fake assembled transaction that succeeds with `value` and reports `hash`. */
const sentTx = (value: unknown, hash = "abc123") => {
  const result = { isErr: () => false, unwrap: () => value, unwrapErr: () => undefined };
  return { result, signAndSend: async () => ({ result, sendTransactionResponse: { hash } }) };
};

describe("createEscrow", () => {
  it("converts amounts, deadlines, terms and review period for the contract", async () => {
    const create = vi.fn(async (_args: any) => sentTx(5n));
    const t = client({ create_escrow: create });
    const out = await t.createEscrow({
      freelancer: FREELANCER, token: "CTOKEN", arbiter: "GARBITER", terms: "abc", reviewPeriod: 86_400,
      milestones: [
        { title: "One", amount: "12.5" },
        { title: "Two", amount: "100", deadline: new Date(1_900_000_500_999) },
        { title: "Three", amount: "1", deadline: 1_900_000_000 },
      ],
    });
    const args = create.mock.calls[0][0];
    expect(args.client).toBe(CLIENT);
    expect(args.arbiter).toBe("GARBITER");
    expect(args.review_period).toBe(86_400n);
    expect(args.terms_hash.toString("hex")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(args.milestones).toEqual([
      { title: "One", amount: 125_000_000n, deadline: 0n },
      { title: "Two", amount: 1_000_000_000n, deadline: 1_900_000_500n },
      { title: "Three", amount: 10_000_000n, deadline: 1_900_000_000n },
    ]);
    expect(out.value).toBe(5n);
    expect(out.txHash).toBe("abc123");
    expect(out.explorerUrl).toBe("https://stellar.expert/explorer/testnet/tx/abc123");
  });

  it("defaults to no review period and no arbiter", async () => {
    const create = vi.fn(async (_args: any) => sentTx(1n));
    await client({ create_escrow: create }).createEscrow({
      freelancer: FREELANCER, token: "CTOKEN", terms: "x", milestones: [{ title: "a", amount: "1" }],
    });
    expect(create.mock.calls[0][0].review_period).toBe(0n);
    expect(create.mock.calls[0][0].arbiter).toBeUndefined();
  });
});

describe("sending transactions", () => {
  it("reports a contract error found during simulation without asking for a signature", async () => {
    const signAndSend = vi.fn();
    const tx = { result: { isErr: () => true, unwrapErr: () => ({ message: "Unauthorized" }) }, signAndSend };
    const t = client({ approve_milestone: async () => tx });
    await expect(t.approveMilestone(1, 0, "ab".repeat(32))).rejects.toMatchObject({ code: "Unauthorized" });
    expect(signAndSend).not.toHaveBeenCalled();
  });

  it("reports other failures before signing as TransactionFailed, with the original words", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signAndSend: async () => { throw new Error("Account not found: GABC"); },
    };
    const t = client({ fund_escrow: async () => tx });
    const e = await t.fundEscrow(1).catch((x) => x);
    expect(e).toBeInstanceOf(TrevloraError);
    expect(e.code).toBe("TransactionFailed");
    expect(e.message).toMatch(/Account not found/);
  });

  it("reports a refusal in the wallet as UserRejected, whatever shape it arrives in", async () => {
    // Stellar Wallets Kit rejects with { code, message }, not an Error.
    for (const thrown of [
      { code: -4, message: "The user rejected this request." },
      new Error("User declined access"),
      new AssembledTransaction.Errors.UserRejected("nope"),
    ]) {
      const tx = { result: { isErr: () => false, unwrap: () => null }, signAndSend: async () => { throw thrown; } };
      const e = await client({ fund_escrow: async () => tx }).fundEscrow(1).catch((x) => x);
      expect(e.code).toBe("UserRejected");
      expect(e.txHash).toBeUndefined();
      expect(e.message).toBe(ERROR_MESSAGES.UserRejected);
    }
  });

  it("does not call a failure after signing a refusal, even if the words say 'rejected'", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signed: { hash: () => Buffer.alloc(32, 0xcd) },
      signAndSend: async () => { throw new Error("the connection was rejected by the proxy"); },
    };
    const e = await client({ fund_escrow: async () => tx }).fundEscrow(1).catch((x) => x);
    expect(e.code).toBe("TransactionPending");
    expect(e.txHash).toBe("cd".repeat(32));
  });

  it("reports a confirmation timeout as TransactionPending with the hash, so it is not retried blindly", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signed: { hash: () => Buffer.alloc(32, 0xab) },
      signAndSend: async () => { throw new SentTransaction.Errors.TransactionStillPending("Waited 60 seconds"); },
    };
    const e = await client({ create_escrow: async () => tx }).createEscrow({
      freelancer: FREELANCER, token: "CTOKEN", terms: "x", milestones: [{ title: "a", amount: "1" }],
    }).catch((x) => x);
    expect(e).toBeInstanceOf(TrevloraError);
    expect(e.code).toBe("TransactionPending");
    expect(e.txHash).toBe("ab".repeat(32));
  });

  it("reports a dropped connection while submitting as TransactionPending too", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signed: { hash: () => Buffer.alloc(32, 1) },
      signAndSend: async () => { throw new TypeError("fetch failed"); },
    };
    const e = await client({ fund_escrow: async () => tx }).fundEscrow(1).catch((x) => x);
    expect(e.code).toBe("TransactionPending");
  });

  it("reports a transaction the network refused as NetworkRejected, which is safe to retry", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signed: { hash: () => Buffer.alloc(32, 2) },
      signAndSend: async () => { throw new SentTransaction.Errors.SendFailed('Sending the transaction to the network failed!\n{ "status": "ERROR" }'); },
    };
    const e = await client({ fund_escrow: async () => tx }).fundEscrow(1).catch((x) => x);
    expect(e.code).toBe("NetworkRejected");
  });

  it("treats a duplicate submission as pending, because the first copy may still land", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signed: { hash: () => Buffer.alloc(32, 3) },
      signAndSend: async () => { throw new SentTransaction.Errors.SendFailed('{ "status": "DUPLICATE" }'); },
    };
    const e = await client({ fund_escrow: async () => tx }).fundEscrow(1).catch((x) => x);
    expect(e.code).toBe("TransactionPending");
  });

  it("reports a transaction that was included but failed, with its hash", async () => {
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signAndSend: async () => ({
        result: { isErr: () => false, unwrap: () => null },
        sendTransactionResponse: { hash: "h1" },
        getTransactionResponse: { status: "FAILED" },
      }),
    };
    const e = await client({ fund_escrow: async () => tx }).fundEscrow(1).catch((x) => x);
    expect(e.code).toBe("TransactionFailed");
    expect(e.txHash).toBe("h1");
  });

  it("reports contract errors that only appear after submission", async () => {
    const failed = { isErr: () => true, unwrapErr: () => ({ message: "TransferMismatch" }) };
    const tx = {
      result: { isErr: () => false, unwrap: () => null },
      signAndSend: async () => ({ result: failed, sendTransactionResponse: { hash: "h" } }),
    };
    const t = client({ fund_escrow: async () => tx });
    await expect(t.fundEscrow(1)).rejects.toMatchObject({ code: "TransferMismatch" });
  });
});

describe("write methods pass ids and indexes through", () => {
  it.each([
    ["fundEscrow", (t: Trevlora) => t.fundEscrow(7), "fund_escrow", { escrow_id: 7n }],
    ["approveMilestone", (t: Trevlora) => t.approveMilestone(7n, 2, "ab".repeat(32)), "approve_milestone", { escrow_id: 7n, milestone: 2, expected_submission: Buffer.from("ab".repeat(32), "hex") }],
    ["rejectSubmission", (t: Trevlora) => t.rejectSubmission(7, 1), "reject_submission", { escrow_id: 7n, milestone: 1 }],
    ["claimAutoApproval", (t: Trevlora) => t.claimAutoApproval(7, 0, "cd".repeat(32)), "claim_auto_approval", { escrow_id: 7n, milestone: 0, expected_submission: Buffer.from("cd".repeat(32), "hex") }],
    ["claimRefund", (t: Trevlora) => t.claimRefund(7, 3), "claim_refund", { escrow_id: 7n, milestone: 3 }],
    ["claimInactiveRefund", (t: Trevlora) => t.claimInactiveRefund(7, 3), "claim_inactive_refund", { escrow_id: 7n, milestone: 3 }],
    ["resolveExpiredDispute", (t: Trevlora) => t.resolveExpiredDispute(7, 1), "resolve_expired_dispute", { escrow_id: 7n, milestone: 1, caller: CLIENT }],
  ])("%s", async (_name, call, method, expected) => {
    const spy = vi.fn(async (_args: any) => sentTx(null));
    await call(client({ [method]: spy }));
    expect(spy.mock.calls[0][0]).toEqual(expected);
  });

  it("cancelEscrow and raiseDispute use the connected account", async () => {
    const cancel = vi.fn(async (_args: any) => sentTx(null));
    const dispute = vi.fn(async (_args: any) => sentTx(null));
    const t = client({ cancel_escrow: cancel, raise_dispute: dispute });
    await t.cancelEscrow(3);
    await t.raiseDispute(3, 1);
    expect(cancel.mock.calls[0][0]).toEqual({ escrow_id: 3n, caller: CLIENT });
    expect(dispute.mock.calls[0][0]).toEqual({ escrow_id: 3n, milestone: 1, caller: CLIENT });
  });
});

describe("errorMessage", () => {
  it("reads Errors, strings and objects with a message or error", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain text")).toBe("plain text");
    expect(errorMessage({ message: "from message", error: "ignored" })).toBe("from message");
    expect(errorMessage({ error: "from error" })).toBe("from error");
  });

  it("never returns [object Object]", () => {
    expect(errorMessage({ code: 7 })).toBe('{"code":7}');
    expect(errorMessage({})).toBe("Unknown error");
    expect(errorMessage(undefined)).toBe("Unknown error");
    expect(errorMessage(null)).toBe("Unknown error");
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(errorMessage(loop)).toBe("Unknown error");
  });
});

describe("waitForTransaction", () => {
  const withRpc = (getTransaction: (hash: string) => Promise<unknown>) => {
    const t = client({});
    (t as any).rpc = { getTransaction };
    return t;
  };

  it("returns the outcome and the contract's return value once the network has it", async () => {
    const { nativeToScVal } = await import("@stellar/stellar-sdk");
    let calls = 0;
    const t = withRpc(async () => (++calls < 3
      ? { status: "NOT_FOUND" }
      : { status: "SUCCESS", returnValue: nativeToScVal(42n, { type: "u64" }) }));
    const out = await t.waitForTransaction("h", { pollMs: 1 });
    expect(out).toEqual({ status: "SUCCESS", txHash: "h", returnValue: 42n });
    expect(calls).toBe(3);
  });

  it("reports a failed transaction", async () => {
    const t = withRpc(async () => ({ status: "FAILED" }));
    expect(await t.waitForTransaction("h", { pollMs: 1 })).toEqual({ status: "FAILED", txHash: "h" });
  });

  it("keeps going through a brief network error", async () => {
    let calls = 0;
    const t = withRpc(async () => { if (++calls === 1) throw new Error("fetch failed"); return { status: "FAILED" }; });
    expect((await t.waitForTransaction("h", { pollMs: 1 })).status).toBe("FAILED");
  });

  it("gives up with NOT_FOUND at the deadline", async () => {
    const t = withRpc(async () => ({ status: "NOT_FOUND" }));
    expect(await t.waitForTransaction("h", { timeoutSeconds: 0.05, pollMs: 5 })).toEqual({ status: "NOT_FOUND", txHash: "h" });
  });
});

describe("canReceive", () => {
  it("reports checked: false instead of throwing when the network can't be reached", async () => {
    const t = client({});
    (t as any).rpc = { getLedgerEntries: async () => { throw new Error("fetch failed"); } };
    const xlm = (await import("@stellar/stellar-sdk")).Asset.native().contractId((await import("./networks.js")).TESTNET.networkPassphrase);
    const account = (await import("@stellar/stellar-sdk")).Keypair.random().publicKey();
    expect(await t.canReceive(account, xlm)).toEqual({ canReceive: true, checked: false });
  });
});

describe("transaction options", () => {
  it("passes fee and timeout to the contract client, and shares one RPC server with it", () => {
    const t = new Trevlora({ contractId: CONTRACT, publicKey: CLIENT, fee: "5000", timeoutInSeconds: 60 });
    const o = (t.contract as any).options;
    expect(o).toMatchObject({ fee: "5000", timeoutInSeconds: 60 });
    expect(o.server).toBe(t.rpc);
  });
});

describe("archived escrows", () => {
  /** What the Stellar SDK does when the network archived what a call must read. */
  const archived = () => ({
    get result(): never {
      throw new AssembledTransaction.Errors.ExpiredState("You need to restore some contract state before you can invoke this method.");
    },
  });

  it("reading an archived escrow throws EscrowArchived, not a raw SDK error", async () => {
    const t = client({ get_escrow: async () => archived() });
    await expect(t.getEscrow(4)).rejects.toMatchObject({ name: "TrevloraError", code: "EscrowArchived" });
  });

  it("writing to an archived escrow throws EscrowArchived before asking the wallet to sign", async () => {
    const signAndSend = vi.fn();
    const t = client({ approve_milestone: async () => Object.assign(archived(), { signAndSend }) });
    await expect(t.approveMilestone(4, 0, "ab".repeat(32))).rejects.toMatchObject({ code: "EscrowArchived" });
    expect(signAndSend).not.toHaveBeenCalled();
  });

  it("explains itself", () => {
    expect(ERROR_MESSAGES.EscrowArchived).toMatch(/restore/i);
  });

  it("restoreEscrow asks the contract client to restore, once", async () => {
    const get = vi.fn(async () => ({}));
    const t = client({ get_escrow: get });
    await t.restoreEscrow(4);
    expect(get).toHaveBeenCalledWith({ escrow_id: 4n }, { restore: true });
  });

  it("restoreEscrow reports a refusal in the wallet as UserRejected", async () => {
    const t = client({ get_escrow: async () => { throw new AssembledTransaction.Errors.UserRejected("declined"); } });
    await expect(t.restoreEscrow(4)).rejects.toMatchObject({ code: "UserRejected" });
  });

  it("restoreEscrow needs a connected account", async () => {
    const t = new Trevlora({ contractId: CONTRACT });
    await expect(t.restoreEscrow(4)).rejects.toThrow();
  });
});

describe("createEscrow validates before building a transaction", () => {
  it("throws a typed error and never reaches the contract", async () => {
    const create = vi.fn();
    const t = client({ create_escrow: create });
    await expect(t.createEscrow({ freelancer: FREELANCER, token: "CTOKEN", terms: "x", milestones: [] }))
      .rejects.toMatchObject({ code: "InvalidMilestoneCount" });
    await expect(t.createEscrow({ freelancer: FREELANCER, token: "CTOKEN", terms: "x", milestones: [{ title: "A", amount: "0" }] }))
      .rejects.toMatchObject({ code: "InvalidAmount" });
    expect(create).not.toHaveBeenCalled();
  });
});

describe("developer-experience guards", () => {
  it("every write refuses to run without a connected account, before touching the contract", async () => {
    const t = new Trevlora({ contractId: CONTRACT }); // no publicKey
    const calls = [
      () => t.fundEscrow(1),
      () => t.submitMilestone(1, 0, "work"),
      () => t.approveMilestone(1, 0, "ab".repeat(32)),
      () => t.rejectSubmission(1, 0),
      () => t.claimAutoApproval(1, 0, "ab".repeat(32)),
      () => t.claimRefund(1, 0),
      () => t.claimInactiveRefund(1, 0),
      () => t.resolveExpiredDispute(1, 0),
      () => t.raiseDispute(1, 0),
      () => t.cancelEscrow(1),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow(/connect a wallet/);
  });

  it("hashes delivery text that looks like a hash, instead of recording it as one", async () => {
    const submit = vi.fn(async () => sentTx(undefined));
    const t = client({ submit_milestone: submit });
    const lookalike = "cd".repeat(32);
    await t.submitMilestone(1, 0, lookalike);
    const sent = (submit.mock.calls[0] as any)[0].submission as Buffer;
    expect(sent.toString("hex")).not.toBe(lookalike);
    await t.submitMilestone(1, 0, { hash: lookalike });
    expect(((submit.mock.calls[1] as any)[0].submission as Buffer).toString("hex")).toBe(lookalike);
  });

  it("exposes the escrow id as a string too", async () => {
    const t = client({ get_escrow: async () => ok(rawEscrow({ id: 12345678901234567890n })) });
    const e = await t.getEscrow(1);
    expect(e.idString).toBe("12345678901234567890");
    expect(() => JSON.stringify(e)).toThrow(); // the bigint id, which idString exists to avoid
  });
});
