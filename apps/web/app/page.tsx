"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { EscrowView } from "@trevlora/sdk";
import { useWallet } from "@/lib/wallet";
import { CONTRACT_ID, tokenSymbol } from "@/lib/config";
import { loadEscrowList } from "@/lib/escrow-list";
import { hiddenKey, parseHidden, serializeHidden } from "@/lib/hidden";
import { DASHBOARD_FILTERS, filterCounts, hasDispute, matchesFilter, pendingActions, sortForDashboard, type DashboardFilter } from "@/lib/escrow-logic";
import { EscrowCard } from "@/components/escrow-card";
import { Reveal } from "@/components/reveal";
import { FaqSection, HowItWorks, RecentEscrows, RolesSection, SilentClientSection } from "@/components/landing";
import { Button, ButtonLink, Card, Spinner, cx } from "@/components/ui";
import { errorText, useToast } from "@/components/toast";

export default function Home() {
  const { address } = useWallet();
  return address ? <Dashboard address={address} /> : <Landing />;
}

function Landing() {
  const { connect, connecting } = useWallet();
  const toast = useToast();
  return (
    <div className="mx-auto max-w-5xl space-y-28 py-12 sm:space-y-36 sm:py-20">
      <section className="max-w-3xl">
        <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Open-source escrow on Stellar</p>
        <h1 className="mt-5 text-4xl font-semibold tracking-tight text-slate-900 sm:text-6xl sm:leading-[1.05]">
          Get paid for the work. Pay only for what&apos;s delivered.
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-relaxed text-slate-600">
          Trevlora locks payment in a smart contract and releases it milestone by milestone. Neither side has to
          trust the other, and nobody, Trevlora included, can touch the funds.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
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

      <HowItWorks />

      <section className="grid gap-10 sm:grid-cols-3 sm:gap-12">
        {[
          ["Non-custodial", "Funds can only ever go to the client or the freelancer. The contract admin can't move them."],
          ["Fair disputes", "Disputes freeze a milestone. Each side can only settle against themselves, unless the client names an arbiter, so check who it is before you start."],
          ["No surprise refunds", "Deadlines never trigger payouts on their own. A client can reclaim only work that was never delivered."],
        ].map(([t, b], i) => (
          <Reveal key={t} className="h-full" delay={i * 120}>
            <div className="h-full border-t-2 border-emerald-600 pt-5">
              <p className="text-lg font-semibold tracking-tight">{t}</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{b}</p>
            </div>
          </Reveal>
        ))}
      </section>

      <RolesSection />

      <SilentClientSection />

      <RecentEscrows />

      <FaqSection />
    </div>
  );
}

function Dashboard({ address }: { address: string }) {
  const { trevlora, docs } = useWallet();
  const [escrows, setEscrows] = useState<EscrowView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [filter, setFilter] = useState<DashboardFilter>("All");
  // Invitations the person chose to hide, kept in this browser.
  const [hidden, setHidden] = useState<Set<string>>(() =>
    typeof window === "undefined" ? new Set() : parseHidden(localStorage.getItem(hiddenKey(CONTRACT_ID, address))),
  );
  const [showHidden, setShowHidden] = useState(false);
  function setHiddenId(id: string, hide: boolean) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (hide) next.add(id);
      else next.delete(id);
      localStorage.setItem(hiddenKey(CONTRACT_ID, address), serializeHidden(next));
      return next;
    });
  }

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    loadEscrowList(trevlora, docs, address)
      .then(({ escrows: list, skipped: unread }) => {
        if (cancelled) return;
        setEscrows(list);
        setSkipped(unread);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [trevlora, docs, address, version]);

  const shown = useMemo(
    () =>
      sortForDashboard(
        (escrows ?? []).filter(
          (e) => matchesFilter(e, filter, address) && (filter !== "Invitations" || showHidden || !hidden.has(e.id.toString())),
        ),
        address,
      ),
    [escrows, filter, address, hidden, showHidden],
  );
  const counts = useMemo(() => {
    const c = filterCounts(escrows ?? [], address);
    // Hidden invitations don't count towards the badge.
    c.Invitations -= (escrows ?? []).filter((e) => matchesFilter(e, "Invitations", address) && hidden.has(e.id.toString())).length;
    return c;
  }, [escrows, address, hidden]);
  const hiddenCount = (escrows ?? []).filter((e) => matchesFilter(e, "Invitations", address) && hidden.has(e.id.toString())).length;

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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Locked in escrow" value={stats.lockedText} />
        <Stat label="Needs your action" value={stats.actions} highlight={stats.actions > 0} onClick={() => setFilter("Needs action")} />
        <Stat label="Open disputes" value={stats.disputes} onClick={() => setFilter("Disputes")} />
        <Stat label="Completed" value={stats.completed} />
      </div>

      {/* One row that scrolls sideways on a phone, instead of wrapping onto a second line. */}
      <div role="tablist" aria-label="Filter escrows" className="-mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 sm:mx-0 sm:px-0">
        {DASHBOARD_FILTERS.map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={cx(
              "-mb-px flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm sm:min-h-0 sm:py-2",
              filter === f ? "border-emerald-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {f}
            {escrows !== null && <span className="text-xs tabular-nums text-slate-400">{counts[f]}</span>}
          </button>
        ))}
      </div>

      {skipped.length > 0 && !error && (
        <Card className="text-sm text-amber-800">
          {skipped.length === 1 ? "1 escrow" : `${skipped.length} escrows`} couldn&apos;t be read just now
          (#{skipped.slice(0, 5).join(", #")}
          {skipped.length > 5 ? ", …" : ""}), so this list may be incomplete.{" "}
          <button className="underline" onClick={load}>
            Try again
          </button>
        </Card>
      )}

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
          <p className="font-medium">{escrows.length === 0 ? "No escrows yet" : filter === "Invitations" ? "No invitations" : "Nothing here"}</p>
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
        <div className="space-y-3">
          {filter === "Invitations" && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <strong>These were created by other people.</strong> Anyone can name any account in an escrow, so nothing here means someone
              agreed to work with you. Nothing is locked in them yet. Check who the client is before you do any work, and hide the ones you
              don&apos;t recognise.
            </p>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            {shown.map((e) => {
              const id = e.id.toString();
              return (
                <div key={id} className="space-y-1.5">
                  <EscrowCard escrow={e} address={address} />
                  {filter === "Invitations" && (
                    <Button variant="ghost" onClick={() => setHiddenId(id, !hidden.has(id))}>
                      {hidden.has(id) ? "Show again" : "Hide this invitation"}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {filter === "Invitations" && hiddenCount > 0 && (
        <Button variant="ghost" onClick={() => setShowHidden((v) => !v)}>
          {showHidden ? "Hide the ones I hid" : `Show ${hiddenCount} hidden`}
        </Button>
      )}
    </div>
  );
}

function Stat({ label, value, highlight, onClick }: { label: string; value: React.ReactNode; highlight?: boolean; onClick?: () => void }) {
  const className = cx("rounded-xl border bg-white p-4 text-left", highlight ? "border-amber-300" : "border-slate-200");
  const body = (
    <>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </>
  );
  // A tile that can filter the list is a button, so keyboard and screen reader users get it too.
  return onClick ? (
    <button type="button" onClick={onClick} className={cx(className, "transition-colors hover:border-emerald-300")}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
