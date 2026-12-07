"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { EscrowView } from "@trevlora/sdk";
import { useWallet } from "@/lib/wallet";
import { tokenSymbol } from "@/lib/config";
import { hasDispute, pendingActions } from "@/lib/escrow-logic";
import { EscrowCard } from "@/components/escrow-card";
import { FaqSection, RecentEscrows, RolesSection, SilentClientSection } from "@/components/landing";
import { Button, ButtonLink, Card, Spinner, cx } from "@/components/ui";
import { errorText, useToast } from "@/components/toast";

export default function Home() {
  const { address } = useWallet();
  return address ? <Dashboard address={address} /> : <Landing />;
}

function Landing() {
  const { connect, connecting } = useWallet();
  const toast = useToast();
  const steps = [
    ["Agree", "Client and freelancer agree on the work, milestones and amounts."],
    ["Fund", "The client deposits the full amount into the Soroban escrow contract."],
    ["Deliver", "The freelancer submits each milestone with a link to the work."],
    ["Approve", "The client approves, and that milestone is paid out instantly."],
    ["Verify", "Every step is a public Stellar transaction anyone can check."],
  ];
  return (
    <div className="space-y-16 py-6">
      <section className="max-w-3xl">
        <p className="text-sm font-medium text-emerald-700">Open-source escrow on Stellar</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
          Get paid for the work. Pay only for what&apos;s delivered.
        </h1>
        <p className="mt-4 text-lg text-slate-600">
          Trevlora locks payment in a smart contract and releases it milestone by milestone. Neither side has to
          trust the other, and nobody, Trevlora included, can touch the funds.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            loading={connecting}
            onClick={() => connect().catch((e) => toast({ kind: "error", message: errorText(e) }))}
            className="px-5 py-2.5"
          >
            Connect wallet to start
          </Button>
          <ButtonLink href="/verify" variant="secondary" className="px-5 py-2.5">
            Verify an escrow
          </ButtonLink>
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">How it works</h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-5">
          {steps.map(([title, body], i) => (
            <li key={title} className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-semibold text-emerald-700">0{i + 1}</span>
              <p className="mt-1 font-medium">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["Non-custodial", "Funds can only ever go to the client or the freelancer. The contract admin can't move them."],
          ["Fair disputes", "Disputes freeze a milestone. Each side can only settle against themselves, unless you agree on an arbiter."],
          ["No surprise refunds", "Deadlines never trigger payouts on their own. A client can reclaim only work that was never delivered."],
        ].map(([t, b]) => (
          <Card key={t}>
            <p className="font-medium">{t}</p>
            <p className="mt-1 text-sm text-slate-600">{b}</p>
          </Card>
        ))}
      </section>

      <RolesSection />

      <SilentClientSection />

      <RecentEscrows />

      <FaqSection />
    </div>
  );
}

const filters = ["All", "Needs action", "In progress", "Disputes", "Closed"] as const;
type Filter = (typeof filters)[number];

function Dashboard({ address }: { address: string }) {
  const { trevlora } = useWallet();
  const [escrows, setEscrows] = useState<EscrowView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("All");

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    trevlora
      .listEscrows({ party: address })
      .then((list) => {
        if (cancelled) return;
        setEscrows(list);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [trevlora, address, version]);

  const shown = useMemo(() => {
    if (!escrows) return [];
    return escrows.filter((e) => {
      switch (filter) {
        case "Needs action":
          return pendingActions(e, address).length > 0;
        case "In progress":
          return e.status === "Funded" || e.status === "Created";
        case "Disputes":
          return hasDispute(e);
        case "Closed":
          return e.status === "Completed" || e.status === "Cancelled";
        default:
          return true;
      }
    });
  }, [escrows, filter, address]);

  const stats = useMemo(() => {
    const locked = new Map<string, number>();
    let actions = 0;
    let completed = 0;
    let disputes = 0;
    for (const e of escrows ?? []) {
      const sym = tokenSymbol(e.token);
      if (Number(e.remainingAmount) > 0) locked.set(sym, (locked.get(sym) ?? 0) + Number(e.remainingAmount));
      if (pendingActions(e, address).length) actions++;
      if (e.status === "Completed") completed++;
      if (hasDispute(e)) disputes++;
    }
    const lockedText = [...locked].map(([s, v]) => `${+v.toFixed(7)} ${s}`).join(" · ") || "0";
    return { lockedText, actions, completed, disputes };
  }, [escrows, address]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your escrows</h1>
          <p className="text-sm text-slate-600">Agreements where you are the client, freelancer or arbiter.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={load}>
            Refresh
          </Button>
          <ButtonLink href="/escrows/new">New escrow</ButtonLink>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Locked in escrow" value={stats.lockedText} />
        <Stat label="Needs your action" value={stats.actions} highlight={stats.actions > 0} />
        <Stat label="Open disputes" value={stats.disputes} />
        <Stat label="Completed" value={stats.completed} />
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {filters.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cx(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              filter === f ? "border-emerald-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {f}
          </button>
        ))}
      </div>

      {error ? (
        <Card className="text-sm text-rose-700">
          Couldn&apos;t load escrows: {error}{" "}
          <button className="underline" onClick={load}>
            Try again
          </button>
        </Card>
      ) : escrows === null ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Loading escrows from Stellar…
        </div>
      ) : shown.length === 0 ? (
        <Card className="py-10 text-center">
          <p className="font-medium">{escrows.length === 0 ? "No escrows yet" : "Nothing here"}</p>
          <p className="mt-1 text-sm text-slate-600">
            {escrows.length === 0
              ? "Create an escrow to hire someone, or share your address with a client."
              : "No escrows match this filter."}
          </p>
          {escrows.length === 0 && (
            <ButtonLink href="/escrows/new" className="mt-4">
              Create your first escrow
            </ButtonLink>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shown.map((e) => (
            <EscrowCard key={e.id.toString()} escrow={e} address={address} />
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: React.ReactNode; highlight?: boolean }) {
  return (
    <div className={cx("rounded-xl border bg-white p-4", highlight ? "border-amber-300" : "border-slate-200")}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
