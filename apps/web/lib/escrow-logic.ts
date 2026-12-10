import { autoApprovalAt, canClaimAutoApproval, canClaimInactiveRefund, fromBaseUnits, toBaseUnits, type EscrowDocuments, type EscrowEvent, type EscrowView, type MilestoneView } from "@trevlora/sdk";

export type Role = "client" | "freelancer" | "arbiter" | "approver" | "viewer";

export function roleOf(escrow: EscrowView, address: string | null): Role {
  if (!address) return "viewer";
  if (address === escrow.client) return "client";
  if (address === escrow.freelancer) return "freelancer";
  if (address === escrow.arbiter) return "arbiter";
  if (escrow.approvers.includes(address)) return "approver";
  return "viewer";
}

export function deadlinePassed(m: MilestoneView, now = Date.now()): boolean {
  return m.deadline !== null && m.deadline.getTime() < now;
}

/** Short descriptions of what `address` needs to do next on this escrow. */
export function pendingActions(escrow: EscrowView, address: string | null, now = new Date()): string[] {
  const role = roleOf(escrow, address);
  const out: string[] = [];
  if (escrow.status === "Created" && role === "client") out.push("Fund the escrow");
  if (escrow.status !== "Funded") return out;
  for (const m of escrow.milestones) {
    if ((role === "client" || role === "approver") && m.status === "Submitted" && address && !m.approvals.includes(address)) {
      out.push(role === "client" ? `Review "${m.title}"` : `Approve "${m.title}"`);
    }
    if (role === "freelancer" && canClaimAutoApproval(escrow, m.index, now)) out.push(`Claim payment for "${m.title}"`);
    if (role === "freelancer" && m.status === "Pending") out.push(`Deliver "${m.title}"`);
    if (m.status === "Disputed" && role !== "viewer") out.push(`Resolve dispute on "${m.title}"`);
    if (role === "client" && canClaimInactiveRefund(escrow, m.index, now)) out.push(`Take back "${m.title}" (freelancer silent for 30 days)`);
  }
  return out;
}

/** Whether paying a milestone takes more than the client's own approval. */
export function needsMoreApprovals(escrow: EscrowView): boolean {
  return escrow.approvalThreshold > 1;
}

/** How far a submitted milestone is toward being paid, and whether `address` has already approved. */
export function approvalProgress(escrow: EscrowView, m: MilestoneView, address: string | null): { have: number; need: number; mine: boolean } {
  return { have: m.approvals.length, need: escrow.approvalThreshold, mine: !!address && m.approvals.includes(address) };
}

/**
 * What the freelancer should know when the client named extra approvers. The freelancer never
 * signed this, but it is fixed before funding, so they can still walk away. Auto-approval after
 * the review period is unaffected. Null when it doesn't apply.
 */
export function approversNotice(escrow: EscrowView, role: Role): string | null {
  if (role !== "freelancer" || !needsMoreApprovals(escrow)) return null;
  if (escrow.status === "Completed" || escrow.status === "Cancelled") return null;
  const n = escrow.approvers.length;
  const how = escrow.reviewPeriod > 0 ? " If they stay silent, you can still claim payment after the review period." : " This escrow has no review period, so silence from the approvers means no payment until they act or a dispute is settled.";
  return `Paying a milestone needs ${escrow.approvalThreshold} approvals: the client${n ? ` and ${escrow.approvalThreshold - 1} of ${n} other approver${n === 1 ? "" : "s"} they named` : ""}.${how}`;
}

/**
 * What the freelancer should know about the arbiter before starting work. The client chose the
 * arbiter alone when creating the escrow, and the freelancer never signed anything, so an arbiter
 * who can split a disputed milestone is someone the freelancer must check. Null when it does not
 * apply: no arbiter, not the freelancer, or the work is already finished or cancelled.
 */
export function arbiterNotice(escrow: EscrowView, role: Role): string | null {
  if (role !== "freelancer" || !escrow.arbiter) return null;
  if (escrow.status !== "Created" && escrow.status !== "Funded") return null;
  return "The client named an arbiter without your agreement. If a milestone is disputed, the arbiter alone can decide how it is split between you and the client. Check that you trust this account before you start.";
}

export function hasDispute(escrow: EscrowView): boolean {
  return escrow.milestones.some((m) => m.status === "Disputed");
}

export function percent(part: string, whole: string): number {
  const w = Number(whole);
  return w > 0 ? Math.min(100, (Number(part) / w) * 100) : 0;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "14 days", "36 hours", "90 minutes", or "Off" for 0. Uses the largest unit that divides evenly. */
export function reviewPeriodLabel(seconds: number): string {
  if (seconds <= 0) return "Off";
  if (seconds % DAY === 0) return plural(seconds / DAY, "day");
  if (seconds % HOUR === 0) return plural(seconds / HOUR, "hour");
  if (seconds % MINUTE === 0) return plural(seconds / MINUTE, "minute");
  return plural(seconds, "second");
}

/** Rounded, human text for how long until `at`: "in 3 days", "in 5 hours", "in 12 minutes", "now" when due. */
export function timeUntil(at: Date, now = new Date()): string {
  const secs = Math.ceil((at.getTime() - now.getTime()) / 1000);
  if (secs <= 0) return "now";
  if (secs >= DAY) return `in ${plural(Math.round(secs / DAY), "day")}`;
  if (secs >= HOUR) return `in ${plural(Math.round(secs / HOUR), "hour")}`;
  if (secs >= MINUTE) return `in ${plural(Math.round(secs / MINUTE), "minute")}`;
  return `in ${plural(secs, "second")}`;
}

/** When a submitted milestone becomes claimable by the freelancer, or null. */
export function claimableAt(escrow: EscrowView, m: MilestoneView): Date | null {
  return autoApprovalAt(escrow, m.index);
}

export type Settlement = { ok: true; toFreelancer: string; toClient: string } | { ok: false; reason: string };

/**
 * How a disputed milestone of `amount` would be split if the freelancer got `input`.
 * The arbiter types a number, so say plainly who gets what, or why it isn't allowed.
 */
export function settlement(amount: string, input: string): Settlement {
  const text = input.trim();
  if (text === "") return { ok: false, reason: "Enter how much the freelancer gets, from 0 to " + amount + "." };
  let wanted: bigint;
  try {
    wanted = toBaseUnits(text);
  } catch {
    return { ok: false, reason: "Enter a plain number such as 60 or 12.5, with at most 7 decimal places." };
  }
  const total = toBaseUnits(amount);
  if (wanted > total) return { ok: false, reason: `The freelancer can get at most ${amount}.` };
  return { ok: true, toFreelancer: fromBaseUnits(wanted), toClient: fromBaseUnits(total - wanted) };
}

/** Half of `amount`, rounded down to the smallest unit, as a decimal string. */
export function halfOf(amount: string): string {
  return fromBaseUnits(toBaseUnits(amount) / 2n);
}

/** Whether the text of the milestone's current delivery is loaded, so it is on screen. */
export function deliveryShown(m: MilestoneView, documents: EscrowDocuments | null): boolean {
  if (!m.submission) return false;
  return !!documents?.deliveries.some((d) => d.milestone === m.index && d.hash === m.submission);
}

/**
 * What someone is about to rule on without having had it on screen. A client who has not
 * opened the delivery is about to pay for it. An arbiter should have read the agreement and
 * the delivery. Empty when everything needed is shown, or there is nothing to read.
 */
export function unreadEvidence(m: MilestoneView, documents: EscrowDocuments | null, needsTerms: boolean): string[] {
  const unread: string[] = [];
  if (needsTerms && !documents?.terms) unread.push("the agreement terms");
  if (m.submission && !deliveryShown(m, documents)) unread.push("the delivery");
  return unread;
}

/** "the delivery", "the agreement terms and the delivery". */
export function listItems(items: string[]): string {
  return items.join(" and ");
}

export type DocsState = "idle" | "needs-signin" | "loading" | "error";

/**
 * What the single sign-in banner at the top of an escrow should show for a party.
 * `signin` asks them to sign in, `signing` says it is happening, `null` means nothing to say
 * (already in, a service error that has its own message, or nothing to sign in for).
 */
export function signInBanner(state: DocsState, hasDocuments: boolean): "signin" | "signing" | null {
  if (state === "needs-signin") return "signin";
  if (state === "loading" && !hasDocuments) return "signing";
  return null;
}

export const DASHBOARD_FILTERS = ["All", "Needs action", "In progress", "Disputes", "Closed", "Invitations"] as const;
export type DashboardFilter = (typeof DASHBOARD_FILTERS)[number];

/**
 * An escrow someone else created that names this account as freelancer or arbiter and hasn't been
 * funded. Only the creator signs to make one, so anyone can name anyone: until money is locked in
 * it and the person has looked, it is an unverified invitation, not part of their work.
 */
export function isInvitation(escrow: EscrowView, address: string | null): boolean {
  if (!address || escrow.status !== "Created") return false;
  return address !== escrow.client && (address === escrow.freelancer || address === escrow.arbiter);
}

/** Whether an escrow belongs under a dashboard filter for this account. Invitations only appear under "Invitations". */
export function matchesFilter(escrow: EscrowView, filter: DashboardFilter, address: string | null): boolean {
  if (filter === "Invitations") return isInvitation(escrow, address);
  if (isInvitation(escrow, address)) return false;
  switch (filter) {
    case "Needs action":
      return pendingActions(escrow, address).length > 0;
    case "In progress":
      return escrow.status === "Funded" || escrow.status === "Created";
    case "Disputes":
      return hasDispute(escrow);
    case "Closed":
      return escrow.status === "Completed" || escrow.status === "Cancelled";
    default:
      return true;
  }
}

/** How many escrows each filter would show, so the tabs can say so. */
export function filterCounts(escrows: EscrowView[], address: string | null): Record<DashboardFilter, number> {
  const counts = {} as Record<DashboardFilter, number>;
  for (const f of DASHBOARD_FILTERS) counts[f] = escrows.filter((e) => matchesFilter(e, f, address)).length;
  return counts;
}

/**
 * Most urgent first: escrows waiting on you, then ones in dispute, then the rest that are
 * still open, then finished ones. Newest first within each group.
 */
export function sortForDashboard(escrows: EscrowView[], address: string | null): EscrowView[] {
  const rank = (e: EscrowView) => {
    if (e.status === "Completed" || e.status === "Cancelled") return 3;
    if (pendingActions(e, address).length > 0) return 0;
    if (hasDispute(e)) return 1;
    return 2;
  };
  return [...escrows].sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/**
 * Whether the client sent this milestone back for changes and the freelancer hasn't resubmitted.
 * The contract clears the submission on rejection, so a rejected milestone looks just like one
 * nobody has delivered. Recent events say it directly. Failing that, a stored delivery for a
 * milestone that has no current submission can only mean the last one was rejected.
 */
export function changesRequested(m: MilestoneView, events: EscrowEvent[] | null, documents: EscrowDocuments | null): boolean {
  if (m.status !== "Pending" || m.submission) return false;
  const history = (events ?? []).filter(
    (e) => (e.type === "milestone_submitted" || e.type === "submission_rejected") && (e.data as { milestone?: number }).milestone === m.index,
  );
  const last = history[history.length - 1]; // events are oldest first
  if (last) return last.type === "submission_rejected";
  return !!documents?.deliveries.some((d) => d.milestone === m.index);
}

export interface WithdrawLine {
  title: string;
  amount: string;
  /** True for work that was delivered and is waiting for review: the freelancer gives up payment for it. */
  forfeited: boolean;
}

/**
 * What cancelling a funded escrow does to each milestone: every `Pending` or `Submitted`
 * milestone goes back to the client, and a `Submitted` one is a delivery the freelancer gives up.
 * Milestones already paid or settled are not touched.
 */
export function withdrawBreakdown(escrow: EscrowView): { lines: WithdrawLine[]; total: string } {
  const lines = escrow.milestones
    .filter((m) => m.status === "Pending" || m.status === "Submitted")
    .map((m) => ({ title: m.title, amount: m.amount, forfeited: m.status === "Submitted" }));
  const total = fromBaseUnits(lines.reduce((sum, l) => sum + toBaseUnits(l.amount), 0n));
  return { lines, total };
}
