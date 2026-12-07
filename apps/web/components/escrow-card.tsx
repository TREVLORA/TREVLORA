import Link from "next/link";
import type { EscrowView } from "@trevlora/sdk";
import { tokenSymbol } from "@/lib/config";
import { percent, pendingActions } from "@/lib/escrow-logic";
import { EscrowStatusBadge, MilestoneStatusBadge } from "./status";
import { shortAddress } from "./address";

export function EscrowCard({ escrow, address }: { escrow: EscrowView; address: string | null }) {
  const symbol = tokenSymbol(escrow.token);
  const actions = pendingActions(escrow, address);
  const role = address === escrow.client ? "Client" : address === escrow.freelancer ? "Freelancer" : "Arbiter";
  const counterparty = address === escrow.client ? escrow.freelancer : escrow.client;
  const paid = percent(escrow.releasedAmount, escrow.totalAmount);
  const refunded = percent(escrow.refundedAmount, escrow.totalAmount);

  return (
    <Link
      href={`/escrows/${escrow.id}`}
      className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-300 hover:shadow"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">
            #{escrow.id.toString()} · You are the {role.toLowerCase()} · with{" "}
            <span className="font-mono">{shortAddress(counterparty)}</span>
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums">
            {escrow.totalAmount} <span className="text-sm font-medium text-slate-500">{symbol}</span>
          </p>
        </div>
        <EscrowStatusBadge status={escrow.status} />
      </div>

      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="bg-emerald-500" style={{ width: `${paid}%` }} />
        <div className="bg-violet-400" style={{ width: `${refunded}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
        {escrow.releasedAmount} paid · {escrow.remainingAmount} locked
      </p>

      <ul className="mt-3 flex flex-wrap gap-1.5">
        {escrow.milestones.map((m) => (
          <li key={m.index} className="flex items-center gap-1 text-xs text-slate-600">
            <span className="max-w-32 truncate">{m.title}</span>
            <MilestoneStatusBadge status={m.status} />
          </li>
        ))}
      </ul>

      {actions.length > 0 && (
        <p className="mt-3 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900">
          Your turn: {actions.join(" · ")}
        </p>
      )}
    </Link>
  );
}
