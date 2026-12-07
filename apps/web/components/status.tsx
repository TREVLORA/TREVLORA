import type { EscrowStatusName, MilestoneStatusName } from "@trevlora/sdk";
import { Badge, type Tone } from "./ui";

const escrowTone: Record<EscrowStatusName, Tone> = {
  Created: "slate",
  Funded: "blue",
  Completed: "emerald",
  Cancelled: "slate",
};
const escrowLabel: Record<EscrowStatusName, string> = {
  Created: "Awaiting funding",
  Funded: "In progress",
  Completed: "Completed",
  Cancelled: "Cancelled",
};

export function EscrowStatusBadge({ status }: { status: EscrowStatusName }) {
  return <Badge tone={escrowTone[status]}>{escrowLabel[status]}</Badge>;
}

const milestoneTone: Record<MilestoneStatusName, Tone> = {
  Pending: "slate",
  Submitted: "amber",
  Disputed: "rose",
  Released: "emerald",
  Refunded: "violet",
  Resolved: "violet",
};
const milestoneLabel: Record<MilestoneStatusName, string> = {
  Pending: "Awaiting delivery",
  Submitted: "Awaiting review",
  Disputed: "Disputed",
  Released: "Paid",
  Refunded: "Refunded",
  Resolved: "Settled",
};

export function MilestoneStatusBadge({ status }: { status: MilestoneStatusName }) {
  return <Badge tone={milestoneTone[status]}>{milestoneLabel[status]}</Badge>;
}
