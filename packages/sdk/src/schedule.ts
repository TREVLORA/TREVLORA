import type { EscrowView } from "./client.js";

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
