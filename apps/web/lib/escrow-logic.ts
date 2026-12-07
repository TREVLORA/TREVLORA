import type { EscrowView, MilestoneView } from "@trevlora/sdk";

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
export function pendingActions(escrow: EscrowView, address: string | null): string[] {
  const role = roleOf(escrow, address);
  const out: string[] = [];
  if (escrow.status === "Created" && role === "client") out.push("Fund the escrow");
  if (escrow.status !== "Funded") return out;
  for (const m of escrow.milestones) {
    if (role === "client" && m.status === "Submitted") out.push(`Review "${m.title}"`);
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
