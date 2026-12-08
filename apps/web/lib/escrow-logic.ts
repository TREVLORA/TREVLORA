import { autoApprovalAt, canClaimAutoApproval, fromBaseUnits, toBaseUnits, type EscrowView, type MilestoneView } from "@trevlora/sdk";

export type Role = "client" | "freelancer" | "arbiter" | "viewer";

export function roleOf(escrow: EscrowView, address: string | null): Role {
  if (!address) return "viewer";
  if (address === escrow.client) return "client";
  if (address === escrow.freelancer) return "freelancer";
  if (address === escrow.arbiter) return "arbiter";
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
    if (role === "client" && m.status === "Submitted") out.push(`Review "${m.title}"`);
    if (role === "freelancer" && canClaimAutoApproval(escrow, m.index, now)) out.push(`Claim payment for "${m.title}"`);
    if (role === "freelancer" && m.status === "Pending") out.push(`Deliver "${m.title}"`);
    if (m.status === "Disputed" && role !== "viewer") out.push(`Resolve dispute on "${m.title}"`);
  }
  return out;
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
