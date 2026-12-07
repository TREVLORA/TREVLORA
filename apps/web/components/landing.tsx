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

/** The review period, which is the answer to "what if my client disappears?". */
export function SilentClientSection() {
  const steps = [
    ["Delivered", "The freelancer submits a milestone. The review clock starts."],
    ["Client reviews", "Within the review period the client can approve, ask for changes or dispute."],
    ["Silence", "If none of that happens, the freelancer can claim payment on their own."],
  ];
  return (
    <section aria-labelledby="silent-heading" className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
      <h2 id="silent-heading" className="text-xl font-semibold tracking-tight">
        What if the client goes quiet?
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Clients choose a review period when they create the escrow, from 3 to 30 days or off, and the freelancer sees it before any work starts. It protects
        freelancers from being stuck, and clients keep the final say until it ends.
      </p>
      <ol className="mt-5 grid gap-4 sm:grid-cols-3">
        {steps.map(([title, body], i) => (
          <li key={title} className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-50 text-xs font-semibold text-emerald-700">{i + 1}</span>
            <div>
              <p className="text-sm font-medium">{title}</p>
              <p className="mt-0.5 text-sm text-slate-600">{body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-xs text-slate-500">
        A dispute freezes the milestone, and resubmitting restarts the clock. With the review period off, payment always needs the client.
      </p>
    </section>
  );
}

const faqs: [string, string][] = [
  ["Who holds the money?", "The escrow smart contract on Stellar. Neither Trevlora nor any server can move it, and funds can only ever go to the client or the freelancer."],
  ["Can the admin take funds?", "No. The admin can only add or remove tokens from the allowlist for new escrows. There is no upgrade path and no function that sends funds anywhere else."],
  ["What if the freelancer never delivers?", "Once a milestone's deadline passes with nothing submitted, the client can reclaim that milestone. Deadlines never move money by themselves."],
  ["Who can cancel?", "Before funding, either party. After funding, only the freelancer, which refunds every unpaid milestone to the client."],
  ["Are my documents private?", "Terms and delivery text are readable only by the parties, but they are not end-to-end encrypted, and the contract stores only SHA-256 fingerprints. Don't put secrets in them."],
  ["Is it audited?", "No. Trevlora runs on Testnet only. Read the security model before ever using real value."],
];

export function FaqSection() {
  return (
    <section aria-labelledby="faq-heading">
      <h2 id="faq-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Questions
      </h2>
      <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {faqs.map(([q, a]) => (
          <details key={q} className="group px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
              {q}
              <span aria-hidden="true" className="text-slate-400 transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="mt-2 text-sm text-slate-600">{a}</p>
          </details>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        More in the{" "}
        <a className="underline" href="https://github.com/TREVLORA/TREVLORA/blob/main/docs/faq.md">
          full FAQ
        </a>{" "}
        and the{" "}
        <a className="underline" href="https://github.com/TREVLORA/TREVLORA/blob/main/docs/security.md">
          security model
        </a>
        .
      </p>
    </section>
  );
}
