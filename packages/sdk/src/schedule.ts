import type { EscrowView } from "./client.js";
import { DISPUTE_TIMEOUT_SECONDS, INACTIVITY_PERIOD_SECONDS } from "./limits.js";

/**
 * When the freelancer may claim payment for a milestone without the client's
 * approval, or null if that isn't possible (no review period, or the milestone
 * isn't awaiting review).
 */
export function autoApprovalAt(escrow: EscrowView, milestone: number): Date | null {
  const m = escrow.milestones[milestone];
  if (!m || escrow.status !== "Funded") return null;
  if (escrow.reviewPeriod === 0 || m.status !== "Submitted" || !m.submittedAt) return null;
  return new Date(m.submittedAt.getTime() + escrow.reviewPeriod * 1000);
}

/** True once the review period for a submitted milestone has ended (inclusive, like the contract). */
export function canClaimAutoApproval(escrow: EscrowView, milestone: number, now: Date = new Date()): boolean {
  const at = autoApprovalAt(escrow, milestone);
  return at !== null && now.getTime() >= at.getTime();
}

/**
 * When the client may take back an undelivered milestone because the freelancer has been silent for
 * 30 days, or null if that never applies to it (the escrow is not funded, or the milestone has been
 * delivered, disputed or settled).
 */
export function inactiveRefundAt(escrow: EscrowView, milestone: number): Date | null {
  const m = escrow.milestones[milestone];
  if (!m || escrow.status !== "Funded" || m.status !== "Pending" || m.submission) return null;
  return new Date(escrow.lastActivity.getTime() + INACTIVITY_PERIOD_SECONDS * 1000);
}

/** True once the client may call `claimInactiveRefund` for this milestone (inclusive, like the contract). */
export function canClaimInactiveRefund(escrow: EscrowView, milestone: number, now: Date = new Date()): boolean {
  const at = inactiveRefundAt(escrow, milestone);
  return at !== null && now.getTime() >= at.getTime();
}

/** When a disputed milestone can be split by timeout, or null if it is not disputed. */
export function disputeTimeoutAt(escrow: EscrowView, milestone: number): Date | null {
  const m = escrow.milestones[milestone];
  if (!m || escrow.status !== "Funded" || m.status !== "Disputed" || !m.disputedAt) return null;
  return new Date(m.disputedAt.getTime() + DISPUTE_TIMEOUT_SECONDS * 1000);
}

/** True once `resolveExpiredDispute` is available for this milestone. */
export function canResolveExpiredDispute(escrow: EscrowView, milestone: number, now: Date = new Date()): boolean {
  const at = disputeTimeoutAt(escrow, milestone);
  return at !== null && now.getTime() >= at.getTime();
}
