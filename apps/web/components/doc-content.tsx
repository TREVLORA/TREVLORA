"use client";

import { useEffect, useState } from "react";
import { sha256 } from "@trevlora/sdk";

/** Only http(s) links are clickable. `javascript:` and similar are shown as plain text. */
export function safeUrl(text: string): string | null {
  const t = text.trim();
  if (/\s/.test(t)) return null;
  try {
    const u = new URL(t);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Shows a stored document and re-checks it in the browser: its SHA-256 must
 * equal `onChain`, the fingerprint the page itself read from the contract. It must
 * never be a hash the document service supplied, or a dishonest service could
 * send altered text together with a matching hash. Pass `null` for a document
 * that is no longer the one recorded on-chain (an earlier submission): it is
 * shown without a verdict.
 */
export function DocContent({ content, onChain }: { content: string; onChain: string | null }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    if (onChain === null) return;
    let cancelled = false;
    sha256(content).then((h) => !cancelled && setOk(h.toString("hex") === onChain));
    return () => {
      cancelled = true;
    };
  }, [content, onChain]);

  const url = safeUrl(content);
  return (
    <div className="space-y-1">
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sm text-emerald-700 underline">
          {content.trim()} ↗
        </a>
      ) : (
        <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{content}</p>
      )}
      {onChain === null && <p className="text-xs text-slate-500">Earlier submission. The chain only keeps the latest, so this can&apos;t be checked.</p>}
      {onChain !== null && ok === true && <p className="text-xs text-emerald-700">✓ Matches the fingerprint recorded on-chain</p>}
      {onChain !== null && ok === false && (
        <p className="rounded bg-rose-50 px-2 py-1 text-xs font-medium text-rose-800">
          ⚠ Does NOT match the on-chain fingerprint. Don&apos;t trust this document.
        </p>
      )}
    </div>
  );
}
