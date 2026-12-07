import { describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EscrowEvent, EscrowView } from "@trevlora/sdk";
import { run, USAGE, UsageError, type Reader } from "./cli.js";

const escrow = (over: Partial<EscrowView> = {}): EscrowView => ({
  id: 7n, client: "GCLIENTCLIENTCLIENTCLIENT", freelancer: "GFREELANCERFREELANCERFREE", arbiter: null,
  token: "CTOKEN", termsHash: "ab".repeat(32), reviewPeriod: 0, totalAmount: "300", fundedAmount: "300",
  releasedAmount: "100", refundedAmount: "0", remainingAmount: "200", status: "Funded", createdAt: new Date(0),
  milestones: [
    { index: 0, title: "Design", amount: "100", deadline: null, status: "Released", submission: null, submittedAt: null, disputedBy: null },
    { index: 1, title: "Build", amount: "200", deadline: new Date("2027-03-01T00:00:00Z"), status: "Pending", submission: null, submittedAt: null, disputedBy: null },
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
