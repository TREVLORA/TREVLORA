"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { EscrowView } from "@trevlora/sdk";
import { useWallet } from "@/lib/wallet";
import { tokenSymbol } from "@/lib/config";
import { Card, Spinner } from "@/components/ui";
import { EscrowStatusBadge } from "@/components/status";
import { shortAddress } from "@/components/address";
import { FundsBar } from "@trevlora/ui";
import { Reveal } from "@/components/reveal";
import { CountUp } from "@/components/count-up";

/** One heading style for every section, so the page reads as a system. */
function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-2xl font-semibold tracking-tight text-slate-900">
      {children}
    </h2>
  );
}

/** The latest escrows on the contract, read live from Stellar. Public data, no wallet needed. */
/** A small coloured disc derived from an address, so the same party always looks the same. */
function Avatar({ address }: { address: string }) {
  let h = 0;
  for (const c of address) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-5 shrink-0 rounded-full ring-2 ring-white"
      style={{ background: `linear-gradient(135deg, hsl(${h} 70% 55%), hsl(${(h + 50) % 360} 70% 45%))` }}
    />
  );
}

export function RecentEscrows({ limit = 3 }: { limit?: number }) {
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
      <Reveal className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <SectionTitle id="recent-heading">Live on Testnet</SectionTitle>
            <span aria-hidden="true" className="relative flex size-2.5">
              <span className="absolute inline-flex size-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {count === null ? (
              "Reading the contract…"
            ) : (
              <>
                <CountUp value={count} /> escrow{count === 1 ? "" : "s"} so far. Open any of them, no wallet needed.
              </>
            )}
          </p>
        </div>
        <Link href="/verify" className="text-sm font-medium text-emerald-700 hover:underline">
          Look up an escrow →
        </Link>
      </Reveal>

      {failed ? (
        <Card className="mt-4 text-sm text-slate-600">Couldn&apos;t reach Stellar RPC just now. Try reloading the page.</Card>
      ) : escrows === null ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Loading from Stellar…
        </div>
      ) : escrows.length === 0 ? (
        <Card className="mt-4 text-sm text-slate-600">No escrows yet. Be the first to create one.</Card>
      ) : (
        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {escrows.map((e, i) => (
            <Reveal as="li" key={e.id.toString()} delay={i * 180} threshold={0.4} className="h-full">
              <Link
                href={`/escrows/${e.id}`}
                className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-600">Escrow #{e.id.toString()}</span>
                  <EscrowStatusBadge status={e.status} />
                </div>
                <p className="mt-4 text-3xl font-semibold tabular-nums tracking-tight">
                  {e.totalAmount} <span className="text-base font-medium text-slate-500">{tokenSymbol(e.token)}</span>
                </p>
                <FundsBar escrow={e} thin className="mt-4" symbol={tokenSymbol(e.token)} />
                <div className="mt-5 flex flex-1 flex-col justify-end gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
                  <span className="font-medium text-slate-600">
                    {e.milestones.length} milestone{e.milestones.length === 1 ? "" : "s"}
                  </span>
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span className="flex -space-x-1.5">
                      <Avatar address={e.client} />
                      <Avatar address={e.freelancer} />
                    </span>
                    {shortAddress(e.client)} → {shortAddress(e.freelancer)}
                  </span>
                </div>
              </Link>
            </Reveal>
          ))}
        </ul>
      )}
    </section>
  );
}

type Tone = { chip: string; bar: string; check: string };
const tones: Record<string, Tone> = {
  sky: { chip: "bg-sky-50 text-sky-700", bar: "bg-sky-500", check: "text-sky-600" },
  emerald: { chip: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500", check: "text-emerald-600" },
  violet: { chip: "bg-violet-50 text-violet-700", bar: "bg-violet-500", check: "text-violet-600" },
};

const iconProps = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const icons = {
  client: (
    <svg {...iconProps}>
      <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" />
      <path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z" />
      <circle cx="16.5" cy="14.5" r="1" />
    </svg>
  ),
  freelancer: (
    <svg {...iconProps}>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" />
    </svg>
  ),
  arbiter: (
    <svg {...iconProps}>
      <path d="M12 4v16M7 20h10M5 7h14" />
      <path d="m5 7-3 7a3 3 0 0 0 6 0L5 7Zm14 0-3 7a3 3 0 0 0 6 0l-3-7Z" />
    </svg>
  ),
};

const roles: { role: string; icon: keyof typeof icons; tone: keyof typeof tones; can: string[]; cannot: string }[] = [
  {
    role: "Client",
    icon: "client",
    tone: "sky",
    can: ["Funds the escrow", "Approves or rejects each delivery", "Reclaims work that was never delivered after its deadline", "Raises a dispute, or concedes one (pays in full)"],
    cannot: "Cannot take funds back once the freelancer has submitted work.",
  },
  {
    role: "Freelancer",
    icon: "freelancer",
    tone: "emerald",
    can: ["Submits each milestone", "Claims payment if the client stays silent past the review period", "Raises a dispute, or concedes one (refunds in full)", "Withdraws from the job, refunding unpaid milestones"],
    cannot: "Cannot pay themselves without the client's approval or an expired review period.",
  },
  {
    role: "Arbiter (optional)",
    icon: "arbiter",
    tone: "violet",
    can: ["Splits a disputed milestone between the two sides"],
    cannot: "Can never send funds to anyone except the client or the freelancer.",
  },
];

/** Who can do what, in plain words. Mirrors the contract's rules. */
export function RolesSection() {
  return (
    <section aria-labelledby="roles-heading">
      <Reveal>
        <SectionTitle id="roles-heading">
          Who can do what
        </SectionTitle>
      </Reveal>
      <div className="mt-8 grid gap-6 md:grid-cols-3">
        {roles.map((r, i) => (
          <Reveal key={r.role} className="h-full" delay={i * 120}>
            <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition duration-200 hover:-translate-y-1 hover:shadow-lg">
              <div aria-hidden="true" className={`h-1 ${tones[r.tone].bar}`} />
              <div className="flex flex-1 flex-col p-6">
                <div className="flex items-center gap-3">
                  <span className={`grid size-10 place-items-center rounded-xl ${tones[r.tone].chip}`}>{icons[r.icon]}</span>
                  <h3 className="text-lg font-semibold tracking-tight">{r.role}</h3>
                </div>
                <ul className="mt-5 flex-1 space-y-3 text-sm text-slate-700">
                  {r.can.map((c) => (
                    <li key={c} className="flex gap-2.5">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`mt-0.5 shrink-0 ${tones[r.tone].check}`}>
                        <path d="m5 12 5 5 9-10" />
                      </svg>
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="flex gap-2.5 border-t border-slate-100 bg-slate-50 px-6 py-4 text-xs leading-relaxed text-slate-600">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true" className="mt-0.5 shrink-0 text-rose-500">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
                <span>{r.cannot}</span>
              </p>
            </article>
          </Reveal>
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
    <Reveal
      as="section"
      aria-labelledby="silent-heading"
      className="overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-white p-6 sm:p-12"
      threshold={0.2}
    >
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white shadow-sm">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="13" r="8" />
            <path d="M12 9v4l2.5 2M9 3h6" />
          </svg>
        </span>
        <div>
          <h2 id="silent-heading" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            What if the client goes quiet?
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
            Clients choose a review period when they create the escrow, from 3 to 30 days or off, and the freelancer sees it before any work starts. It protects
            freelancers from being stuck, and clients keep the final say until it ends.
          </p>
        </div>
      </div>

      <ol className="mt-10 grid gap-4 sm:grid-cols-3 sm:gap-6">
        {steps.map(([title, body], i) => {
          const last = i === steps.length - 1;
          return (
            <Reveal
              as="li"
              key={title}
              className={`relative rounded-2xl border p-5 ${last ? "border-emerald-600 bg-emerald-600 text-white shadow-md" : "border-slate-200 bg-white shadow-sm"}`}
              delay={300 + i * 200}
              threshold={0.2}
            >
              <span
                className={`grid size-7 place-items-center rounded-full text-xs font-semibold ${last ? "bg-white text-emerald-700" : "bg-emerald-50 text-emerald-700"}`}
              >
                {i + 1}
              </span>
              <p className="mt-3 text-base font-semibold">{title}</p>
              <p className={`mt-1 text-sm leading-relaxed ${last ? "text-emerald-50" : "text-slate-600"}`}>{body}</p>
              {!last && (
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="absolute -bottom-3.5 left-1/2 hidden -translate-x-1/2 rotate-90 text-emerald-600 max-sm:block sm:-right-5 sm:bottom-auto sm:left-auto sm:top-1/2 sm:block sm:-translate-y-1/2 sm:translate-x-0 sm:rotate-0"
                >
                  <path d="M5 12h14m-6-6 6 6-6 6" />
                </svg>
              )}
            </Reveal>
          );
        })}
      </ol>

      <p className="mt-8 flex gap-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="mt-px shrink-0 text-slate-400">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
        <span>A dispute freezes the milestone, and resubmitting restarts the clock. With the review period off, payment always needs the client.</span>
      </p>
    </Reveal>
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
    <section aria-labelledby="faq-heading" className="grid gap-10 lg:grid-cols-[18rem_1fr] lg:gap-16">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <SectionTitle id="faq-heading">Questions</SectionTitle>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          More in the{" "}
          <a className="font-medium text-emerald-700 underline-offset-4 hover:underline" href="https://github.com/TREVLORA/TREVLORA/blob/main/docs/faq.md">
            full FAQ
          </a>{" "}
          and the{" "}
          <a className="font-medium text-emerald-700 underline-offset-4 hover:underline" href="https://github.com/TREVLORA/TREVLORA/blob/main/docs/security.md">
            security model
          </a>
          .
        </p>
      </div>
      <div className="space-y-3">
        {faqs.map(([q, a], i) => (
          <Reveal as="div" key={q} delay={i * 120} threshold={0.3}>
            <details className="group rounded-2xl border border-slate-200 bg-white transition-colors duration-200 open:border-emerald-300 open:bg-emerald-50/40 hover:border-slate-300 open:hover:border-emerald-300">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 [&::-webkit-details-marker]:hidden">
                {q}
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 transition-colors group-open:bg-emerald-600 group-open:text-white"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <path d="M5 12h14" />
                    <path d="M12 5v14" className="origin-center transition-transform duration-200 group-open:scale-y-0" />
                  </svg>
                </span>
              </summary>
              <p className="faq-answer px-5 pb-5 text-sm leading-relaxed text-slate-600">{a}</p>
            </details>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

const journey = [
  ["Agree", "Client and freelancer agree on the work, the milestones and the amounts.", "The agreement text is fingerprinted with SHA-256. Only the fingerprint goes on-chain, so the terms can't be quietly changed later."],
  ["Fund", "The client deposits the full amount into the Soroban escrow contract.", "From this moment the money is locked in the contract. Not with Trevlora, not with the other side."],
  ["Deliver", "The freelancer submits each milestone with a link to the work.", "Only a fingerprint of the delivery is recorded, so the client reviews exactly what was submitted."],
  ["Approve", "The client approves, and that milestone is paid out instantly.", "Not happy? Ask for changes or raise a dispute. If the client goes silent, a review period lets the freelancer claim."],
  ["Verify", "Every step is a public Stellar transaction anyone can check.", "Anyone can look up an escrow and see its parties, what is locked and what has been paid, with no wallet."],
] as const;

/** A vertical timeline: each step animates in on its own as you scroll to it. */
export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading">
      <SectionTitle id="how-heading">
        How it works
      </SectionTitle>
      <ol className="mt-8">
        {journey.map(([title, body, detail], i) => {
          const last = i === journey.length - 1;
          return (
            <Reveal as="li" key={title} className="group relative flex gap-5 pb-12 last:pb-0 sm:gap-8" threshold={0.35}>
              {/* The dot and the line below it fill with emerald once the step has revealed. */}
              <div className="flex flex-col items-center">
                <span className="step-dot grid size-9 shrink-0 place-items-center rounded-full border-2 border-slate-300 bg-white text-sm font-semibold text-slate-500">
                  {i + 1}
                </span>
                {!last && <span aria-hidden="true" className="step-line mt-2 w-0.5 flex-1 rounded bg-slate-200" />}
              </div>
              <div className="min-w-0 max-w-2xl flex-1 pt-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Step {i + 1}</p>
                <h3 className="mt-1 text-xl font-semibold tracking-tight">{title}</h3>
                <p className="mt-2 text-base text-slate-700">{body}</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">{detail}</p>
              </div>
            </Reveal>
          );
        })}
      </ol>
    </section>
  );
}
