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
