import { describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EscrowEvent, EscrowView } from "@trevlora/sdk";
import { run, USAGE, UsageError, type Reader } from "./cli.js";

const escrow = (over: Partial<EscrowView> = {}): EscrowView => ({
  id: 7n, idString: "7", client: "GCLIENTCLIENTCLIENTCLIENT", freelancer: "GFREELANCERFREELANCERFREE", arbiter: null,
  token: "CTOKEN", termsHash: "ab".repeat(32), reviewPeriod: 0, totalAmount: "300", fundedAmount: "300",
  releasedAmount: "100", refundedAmount: "0", remainingAmount: "200", status: "Funded", createdAt: new Date(0), lastActivity: new Date(0), approvers: [], approvalThreshold: 1,
  milestones: [
    { index: 0, title: "Design", amount: "100", deadline: null, status: "Released", submission: null, submittedAt: null, disputedBy: null, disputedAt: null, approvals: [] },
    { index: 1, title: "Build", amount: "200", deadline: new Date("2027-03-01T00:00:00Z"), status: "Pending", submission: null, submittedAt: null, disputedBy: null, disputedAt: null, approvals: [] },
  ],
  ...over,
});

const reader = (over: Partial<Reader> = {}): Reader => ({
  getEscrow: vi.fn(async () => escrow()),
  listEscrows: vi.fn(async () => [escrow(), escrow({ id: 6n })]),
  getEvents: vi.fn(async () => []),
  ...over,
});

describe("help", () => {
  it("shows usage with no command or --help", async () => {
    expect(await run([], reader())).toBe(USAGE);
    expect(await run(["get", "--help"], reader())).toBe(USAGE);
    expect(await run(["-h"], reader())).toBe(USAGE);
  });
  it("rejects unknown commands", async () => {
    await expect(run(["frobnicate"], reader())).rejects.toThrow(UsageError);
  });
});

describe("get", () => {
  it("prints a readable summary", async () => {
    const out = await run(["get", "7"], reader());
    expect(out).toContain("Escrow #7  Funded");
    expect(out).toContain("arbiter     none");
    expect(out).toContain("review      off");
    expect(out).toContain("funds       total 300, released 100, refunded 0, held 200");
    expect(out).toContain("0. Design  100  Released");
    expect(out).toContain("1. Build  200  Pending  due 2027-03-01");
  });
  it("asks the reader for the right id", async () => {
    const r = reader();
    await run(["get", "42"], r);
    expect(r.getEscrow).toHaveBeenCalledWith(42n);
  });
  it("shows the review period when there is one", async () => {
    const out = await run(["get", "7"], reader({ getEscrow: async () => escrow({ reviewPeriod: 604_800 }) }));
    expect(out).toContain("review      604800s");
  });
  it("rejects missing or malformed ids", async () => {
    for (const args of [["get"], ["get", "abc"], ["get", "0"], ["get", "-1"], ["get", "1.5"]]) {
      await expect(run(args, reader()), args.join(" ")).rejects.toThrow(UsageError);
    }
  });
});

describe("list", () => {
  it("prints an aligned table", async () => {
    const out = await run(["list"], reader());
    const lines = out.split("\n");
    expect(lines[0]).toMatch(/^ID\s+STATUS\s+TOTAL\s+CLIENT\s+FREELANCER$/);
    expect(lines[1]).toMatch(/^#7\s+Funded\s+300\s+GCLIE…LIENT\s+GFREE…RFREE$/);
    expect(lines).toHaveLength(3);
  });
  it("passes the filters through", async () => {
    const r = reader();
    await run(["list", "--party", "GABC", "--limit", "5"], r);
    expect(r.listEscrows).toHaveBeenCalledWith({ party: "GABC", limit: 5 });
  });
  it("says so when nothing matches", async () => {
    expect(await run(["list"], reader({ listEscrows: async () => [] }))).toBe("No escrows found.");
  });
  it("rejects a bad --limit", async () => {
    for (const bad of ["0", "-2", "x", "1.5"]) {
      await expect(run(["list", "--limit", bad], reader()), bad).rejects.toThrow(/--limit/);
    }
  });
});

describe("events", () => {
  const events: EscrowEvent[] = [
    { type: "escrow_created", escrowId: 7n, data: {}, ledger: 100, at: new Date("2027-01-10T12:00:00Z"), txHash: "a".repeat(64), id: "1" },
    { type: "milestone_released", escrowId: 7n, data: { amount: 5n }, ledger: 105, at: new Date("2027-01-11T12:00:00Z"), txHash: "b".repeat(64), id: "2" },
  ];
  it("prints one line per event, oldest first as given", async () => {
    const out = await run(["events", "7"], reader({ getEvents: async () => events }));
    const lines = out.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("2027-01-10T12:00:00.000Z");
    expect(lines[0]).toContain("escrow_created");
    expect(lines[1]).toContain("milestone_released");
    expect(lines[1]).toContain("ledger 105");
  });
  it("explains an empty result", async () => {
    expect(await run(["events", "7"], reader())).toMatch(/retention window/);
  });
});

describe("--json", () => {
  it("prints parseable JSON, with bigints as strings", async () => {
    const out = JSON.parse(await run(["get", "7", "--json"], reader()));
    expect(out.id).toBe("7");
    expect(out.status).toBe("Funded");
    expect(out.milestones).toHaveLength(2);
  });
  it("works for list and events too", async () => {
    expect(JSON.parse(await run(["list", "--json"], reader()))).toHaveLength(2);
    expect(JSON.parse(await run(["events", "7", "--json"], reader()))).toEqual([]);
  });
});

describe("hash", () => {
  it("fingerprints text the same way the contract inputs are hashed", async () => {
    expect(await run(["hash", "abc"], reader())).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("fingerprints a file with @path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "trevlora-cli-"));
    const file = join(dir, "terms.txt");
    await writeFile(file, "abc");
    expect(await run(["hash", `@${file}`], reader())).toBe(await run(["hash", "abc"], reader()));
  });
  it("outputs JSON when asked", async () => {
    expect(JSON.parse(await run(["hash", "", "--json"], reader()))).toBeDefined();
  });
  it("needs something to hash", async () => {
    await expect(run(["hash"], reader())).rejects.toThrow(UsageError);
  });
  it("reports a missing file", async () => {
    await expect(run(["hash", "@/definitely/not/here.txt"], reader())).rejects.toThrow(/ENOENT/);
  });
});

describe("bad flags", () => {
  it("are usage errors", async () => {
    await expect(run(["get", "1", "--bogus"], reader())).rejects.toThrow(UsageError);
    await expect(run(["list", "--limit"], reader())).rejects.toThrow(UsageError);
    await expect(run(["get", "-1"], reader())).rejects.toThrow(/Unknown option/);
  });
});
