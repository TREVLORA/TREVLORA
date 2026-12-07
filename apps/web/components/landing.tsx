"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { EscrowView } from "@trevlora/sdk";
import { useWallet } from "@/lib/wallet";
import { tokenSymbol } from "@/lib/config";
import { Card, Spinner } from "@/components/ui";
import { EscrowStatusBadge } from "@/components/status";
import { shortAddress } from "@/components/address";

/** The latest escrows on the contract, read live from Stellar. Public data, no wallet needed. */
export function RecentEscrows({ limit = 4 }: { limit?: number }) {
  const { trevlora } = useWallet();
  const [escrows, setEscrows] = useState<EscrowView[] | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([trevlora.escrowCount(), trevlora.listEscrows({ limit })])
      .then(([n, list]) => {
        if (cancelled) return;
        setCount(n);
        setEscrows(list);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [trevlora, limit]);

  return (
    <section aria-labelledby="recent-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="recent-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Live on Testnet
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {count === null ? "Reading the contract…" : `${count} escrow${count === 1 ? "" : "s"} so far. Open any of them, no wallet needed.`}
          </p>
        </div>
        <Link href="/verify" className="text-sm font-medium text-emerald-700 hover:underline">
          Look up an escrow →
        </Link>
      </div>

      {failed ? (
        <Card className="mt-4 text-sm text-slate-600">Couldn&apos;t reach Stellar RPC just now. Try reloading the page.</Card>
      ) : escrows === null ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Loading from Stellar…
        </div>
      ) : escrows.length === 0 ? (
        <Card className="mt-4 text-sm text-slate-600">No escrows yet. Be the first to create one.</Card>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {escrows.map((e) => (
            <li key={e.id.toString()}>
              <Link
                href={`/escrows/${e.id}`}
                className="block rounded-xl border border-slate-200 bg-white p-4 transition hover:border-emerald-300 hover:shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">Escrow #{e.id.toString()}</span>
                  <EscrowStatusBadge status={e.status} />
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {e.totalAmount} <span className="text-sm font-medium text-slate-500">{tokenSymbol(e.token)}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {e.milestones.length} milestone{e.milestones.length === 1 ? "" : "s"} · {shortAddress(e.client)} → {shortAddress(e.freelancer)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const roles: { role: string; can: string[]; cannot: string }[] = [
  {
    role: "Client",
    can: ["Funds the escrow", "Approves or rejects each delivery", "Reclaims work that was never delivered after its deadline", "Raises a dispute, or concedes one (pays in full)"],
    cannot: "Cannot take funds back once the freelancer has submitted work.",
  },
  {
    role: "Freelancer",
    can: ["Submits each milestone", "Claims payment if the client stays silent past the review period", "Raises a dispute, or concedes one (refunds in full)", "Withdraws from the job, refunding unpaid milestones"],
    cannot: "Cannot pay themselves without the client's approval or an expired review period.",
  },
  {
    role: "Arbiter (optional)",
    can: ["Splits a disputed milestone between the two sides"],
    cannot: "Can never send funds to anyone except the client or the freelancer.",
  },
];

/** Who can do what, in plain words. Mirrors the contract's rules. */
export function RolesSection() {
  return (
    <section aria-labelledby="roles-heading">
      <h2 id="roles-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Who can do what
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {roles.map((r) => (
          <Card key={r.role} className="flex flex-col">
            <h3 className="font-medium">{r.role}</h3>
            <ul className="mt-2 flex-1 space-y-1.5 text-sm text-slate-600">
              {r.can.map((c) => (
                <li key={c} className="flex gap-2">
                  <span aria-hidden="true" className="text-emerald-600">✓</span>
                  <span>{c}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">{r.cannot}</p>
          </Card>
        ))}
      </div>
    </section>
  );
}
