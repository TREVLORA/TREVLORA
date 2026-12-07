import type { ReactNode } from "react";
import type { EscrowStatusName, MilestoneStatusName } from "@trevlora/sdk";

export type Tone = "slate" | "blue" | "amber" | "emerald" | "rose" | "violet";

export function Badge({ tone = "slate", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={className ? `tv-badge ${className}` : "tv-badge"} data-tone={tone}>
      {children}
    </span>
  );
}

export const escrowStatus: Record<EscrowStatusName, { tone: Tone; label: string }> = {
  Created: { tone: "slate", label: "Awaiting funding" },
  Funded: { tone: "blue", label: "In progress" },
  Completed: { tone: "emerald", label: "Completed" },
  Cancelled: { tone: "slate", label: "Cancelled" },
};

export const milestoneStatus: Record<MilestoneStatusName, { tone: Tone; label: string }> = {
  Pending: { tone: "slate", label: "Awaiting delivery" },
  Submitted: { tone: "amber", label: "Awaiting review" },
  Disputed: { tone: "rose", label: "Disputed" },
  Released: { tone: "emerald", label: "Paid" },
  Refunded: { tone: "violet", label: "Refunded" },
  Resolved: { tone: "violet", label: "Settled" },
};

export function EscrowStatusBadge({ status, className }: { status: EscrowStatusName; className?: string }) {
  const s = escrowStatus[status];
  return <Badge tone={s.tone} className={className}>{s.label}</Badge>;
}

export function MilestoneStatusBadge({ status, className }: { status: MilestoneStatusName; className?: string }) {
  const s = milestoneStatus[status];
  return <Badge tone={s.tone} className={className}>{s.label}</Badge>;
}
