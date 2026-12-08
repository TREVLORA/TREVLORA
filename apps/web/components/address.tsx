"use client";

import { useState } from "react";
import { useWallet } from "@/lib/wallet";
import { NETWORK } from "@/lib/config";

export function shortAddress(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

export function Address({ value, link = true }: { value: string; link?: boolean }) {
  const { address } = useWallet();
  const [copied, setCopied] = useState(false);
  const isYou = address === value;
  const href = `${NETWORK.explorerUrl}/${value.startsWith("C") ? "contract" : "account"}/${value}`;
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-sm">
      {link ? (
        <a href={href} target="_blank" rel="noreferrer" className="text-slate-800 hover:text-emerald-700 hover:underline" title={value}>
          {shortAddress(value)}
        </a>
      ) : (
        <span title={value}>{shortAddress(value)}</span>
      )}
      {isYou && <span className="rounded bg-emerald-100 px-1 font-sans text-[10px] font-semibold uppercase text-emerald-800">You</span>}
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="-my-3 px-2 py-3 font-sans text-xs text-slate-400 hover:text-slate-700"
        aria-label="Copy address"
      >
        {copied ? "copied" : "copy"}
      </button>
    </span>
  );
}
