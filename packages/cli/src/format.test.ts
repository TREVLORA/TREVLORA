import { describe, expect, it } from "vitest";
import type { EscrowEvent, EscrowView } from "@trevlora/sdk";
import { formatEscrow, formatEvents, formatList, toJson } from "./format.js";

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

describe("toJson", () => {
  it("serialises bigint values as strings", () => {
    expect(JSON.parse(toJson({ id: 7n }))).toEqual({ id: "7" });
  });

  it("serialises dates as ISO strings", () => {
    expect(JSON.parse(toJson({ at: new Date(0) }))).toEqual({ at: "1970-01-01T00:00:00.000Z" });
  });
});

describe("formatEscrow", () => {
  it("prints the header, parties and fund totals", () => {
    const out = formatEscrow(escrow());
    expect(out).toContain("Escrow #7  Funded");
    expect(out).toContain("arbiter     none");
    expect(out).toContain("total 300, released 100, refunded 0, held 200");
  });

  it("shows the review period as off or in seconds", () => {
    expect(formatEscrow(escrow({ reviewPeriod: 0 }))).toContain("review      off");
    expect(formatEscrow(escrow({ reviewPeriod: 86400 }))).toContain("review      86400s");
  });

  it("lists milestones and only shows a due date when there is a deadline", () => {
    const lines = formatEscrow(escrow()).split("\n");
    expect(lines).toContain("    0. Design  100  Released");
    expect(lines).toContain("    1. Build  200  Pending  due 2027-03-01");
  });

  it("prints the arbiter when one is set", () => {
    expect(formatEscrow(escrow({ arbiter: "GARBITER" }))).toContain("arbiter     GARBITER");
  });
});

describe("formatList", () => {
  it("says so when there are no escrows", () => {
    expect(formatList([])).toBe("No escrows found.");
  });

  it("aligns columns and shortens long addresses", () => {
    const lines = formatList([escrow(), escrow({ id: 12n, status: "Completed" })]).split("\n");
    expect(lines[0]).toMatch(/^ID\s+STATUS\s+TOTAL\s+CLIENT\s+FREELANCER$/);
    expect(lines[1]).toContain("#7");
    expect(lines[1]).toContain("GCLIE…LIENT");
    expect(lines[2]).toContain("#12");
    // the STATUS column starts at the same offset on every row
    const col = lines[0].indexOf("STATUS");
    expect(lines[1].indexOf("Funded")).toBe(col);
    expect(lines[2].indexOf("Completed")).toBe(col);
  });

  it("leaves short addresses untouched and has no trailing whitespace", () => {
    const [, row] = formatList([escrow({ client: "GSHORT", freelancer: "GSHORT2" })]).split("\n");
    expect(row).toContain("GSHORT");
    expect(row).toBe(row.trimEnd());
  });
});

describe("formatEvents", () => {
  const event = (over: Partial<EscrowEvent> = {}): EscrowEvent =>
    ({ type: "MilestoneReleased", ledger: 123, at: new Date(0), txHash: "f".repeat(64), ...over }) as EscrowEvent;

  it("explains an empty result", () => {
    expect(formatEvents([])).toContain("No events");
  });

  it("prints one line per event with a shortened hash", () => {
    const out = formatEvents([event(), event({ ledger: 124 })]).split("\n");
    expect(out).toHaveLength(2);
    expect(out[0]).toContain("1970-01-01T00:00:00.000Z");
    expect(out[0]).toContain("MilestoneReleased");
    expect(out[0]).toContain("ledger 123");
    expect(out[0]).toContain("fffff…fffff");
  });
});
