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
