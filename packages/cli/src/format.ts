import type { EscrowEvent, EscrowView } from "@trevlora/sdk";

/** JSON that survives bigint and Date values. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
}

const short = (s: string) => (s.length > 12 ? `${s.slice(0, 5)}…${s.slice(-5)}` : s);

export function formatEscrow(e: EscrowView): string {
  const lines = [
    `Escrow #${e.id}  ${e.status}`,
    `  client      ${e.client}`,
    `  freelancer  ${e.freelancer}`,
    `  arbiter     ${e.arbiter ?? "none"}`,
    `  token       ${e.token}`,
    `  terms hash  ${e.termsHash}`,
    `  review      ${e.reviewPeriod === 0 ? "off" : `${e.reviewPeriod}s`}`,
    `  funds       total ${e.totalAmount}, released ${e.releasedAmount}, refunded ${e.refundedAmount}, held ${e.remainingAmount}`,
    "  milestones",
  ];
  for (const m of e.milestones) {
    const due = m.deadline ? `  due ${m.deadline.toISOString().slice(0, 10)}` : "";
    lines.push(`    ${m.index}. ${m.title}  ${m.amount}  ${m.status}${due}`);
  }
  return lines.join("\n");
}

export function formatList(escrows: EscrowView[]): string {
  if (escrows.length === 0) return "No escrows found.";
  const rows = escrows.map((e) => [`#${e.id}`, e.status, e.totalAmount, short(e.client), short(e.freelancer)]);
  const head = ["ID", "STATUS", "TOTAL", "CLIENT", "FREELANCER"];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [line(head), ...rows.map(line)].join("\n");
}

export function formatEvents(events: EscrowEvent[]): string {
  if (events.length === 0) return "No events in the RPC retention window (about 7 days).";
  return events
    .map((e) => `${e.at.toISOString()}  ${e.type.padEnd(24)} ledger ${e.ledger}  ${short(e.txHash)}`)
    .join("\n");
}
