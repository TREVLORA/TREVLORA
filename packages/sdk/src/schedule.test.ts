import { describe, expect, it } from "vitest";
import {
  autoApprovalAt,
  canClaimAutoApproval,
  canClaimInactiveRefund,
  canResolveExpiredDispute,
  disputeTimeoutAt,
  inactiveRefundAt, type EscrowView,
  type MilestoneView,
} from "./index.js";

const T0 = new Date("2027-01-10T12:00:00Z");
const DAY = 86_400;

function milestone(over: Partial<MilestoneView> = {}): MilestoneView {
  return {
    index: 0, title: "m", amount: "100", deadline: null, status: "Submitted",
    submission: "ab".repeat(32), submittedAt: T0, disputedBy: null, disputedAt: null, approvals: [], ...over,
  };
}
function escrow(over: Partial<EscrowView> = {}, m: Partial<MilestoneView> = {}): EscrowView {
  return {
    id: 1n, idString: "1", client: "G1", freelancer: "G2", arbiter: null, token: "C", termsHash: "00",
    reviewPeriod: 7 * DAY, totalAmount: "100", fundedAmount: "100", releasedAmount: "0",
    refundedAmount: "0", remainingAmount: "100", status: "Funded", createdAt: T0, lastActivity: T0, approvers: [], approvalThreshold: 1,
    milestones: [milestone(m)], ...over,
  };
}

describe("autoApprovalAt", () => {
  it("is the submission time plus the review period", () => {
    expect(autoApprovalAt(escrow(), 0)).toEqual(new Date("2027-01-17T12:00:00Z"));
  });

  it("is null when there is nothing to claim", () => {
    expect(autoApprovalAt(escrow({ reviewPeriod: 0 }), 0)).toBeNull();
    expect(autoApprovalAt(escrow({}, { status: "Pending", submittedAt: null }), 0)).toBeNull();
    expect(autoApprovalAt(escrow({}, { status: "Disputed" }), 0)).toBeNull();
    expect(autoApprovalAt(escrow({}, { status: "Released" }), 0)).toBeNull();
    expect(autoApprovalAt(escrow({ status: "Cancelled" }), 0)).toBeNull();
    expect(autoApprovalAt(escrow(), 5)).toBeNull();
  });
});

describe("canClaimAutoApproval", () => {
  const e = escrow();
  it("is false before, true exactly at, and true after the deadline", () => {
    expect(canClaimAutoApproval(e, 0, new Date("2027-01-17T11:59:59Z"))).toBe(false);
    expect(canClaimAutoApproval(e, 0, new Date("2027-01-17T12:00:00Z"))).toBe(true);
    expect(canClaimAutoApproval(e, 0, new Date("2027-03-01T00:00:00Z"))).toBe(true);
  });
  it("is false without a review period", () => {
    expect(canClaimAutoApproval(escrow({ reviewPeriod: 0 }), 0, new Date("2030-01-01"))).toBe(false);
  });
});

import { toTrevloraError } from "./client.js";

describe("toTrevloraError", () => {
  it("recognizes a contract error by its name or by its doc text", () => {
    const docs = new Map([["The client's review period for this submission has not ended yet.", "ReviewPeriodNotElapsed"]]);
    expect(toTrevloraError({ message: "Unauthorized" }).code).toBe("Unauthorized");
    const e = toTrevloraError({ message: "The client's review period for this submission has not ended yet." }, docs);
    expect(e.code).toBe("ReviewPeriodNotElapsed");
  });
  it("falls back to TransactionFailed for anything else", () => {
    expect(toTrevloraError({ message: "boom" }).code).toBe("TransactionFailed");
  });
});

describe("inactiveRefundAt and canClaimInactiveRefund", () => {
  const pending = { status: "Pending" as const, submission: null, submittedAt: null };
  it("is 30 days after the freelancer's last activity", () => {
    expect(inactiveRefundAt(escrow({}, pending), 0)).toEqual(new Date("2027-02-09T12:00:00Z"));
  });
  it("opens exactly at 30 days", () => {
    const e = escrow({}, pending);
    expect(canClaimInactiveRefund(e, 0, new Date("2027-02-09T11:59:59Z"))).toBe(false);
    expect(canClaimInactiveRefund(e, 0, new Date("2027-02-09T12:00:00Z"))).toBe(true);
  });
  it("never applies to delivered, disputed or settled milestones, or an escrow that is not funded", () => {
    expect(inactiveRefundAt(escrow(), 0)).toBeNull(); // Submitted
    expect(inactiveRefundAt(escrow({}, { status: "Disputed" }), 0)).toBeNull();
    expect(inactiveRefundAt(escrow({}, { status: "Released" }), 0)).toBeNull();
    expect(inactiveRefundAt(escrow({ status: "Created" }, pending), 0)).toBeNull();
    expect(inactiveRefundAt(escrow({}, pending), 5)).toBeNull();
  });
});

describe("disputeTimeoutAt and canResolveExpiredDispute", () => {
  const disputed = { status: "Disputed" as const, disputedAt: T0 };
  it("is 14 days after the dispute was raised", () => {
    expect(disputeTimeoutAt(escrow({}, disputed), 0)).toEqual(new Date("2027-01-24T12:00:00Z"));
  });
  it("opens exactly at 14 days", () => {
    const e = escrow({}, disputed);
    expect(canResolveExpiredDispute(e, 0, new Date("2027-01-24T11:59:59Z"))).toBe(false);
    expect(canResolveExpiredDispute(e, 0, new Date("2027-01-24T12:00:00Z"))).toBe(true);
  });
  it("is null when nothing is disputed", () => {
    expect(disputeTimeoutAt(escrow(), 0)).toBeNull();
  });
});
