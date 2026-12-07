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
 * equal the fingerprint recorded on-chain, so the server can't alter it unnoticed.
 */
export function DocContent({ content, hash }: { content: string; hash: string }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    sha256(content).then((h) => !cancelled && setOk(h.toString("hex") === hash));
    return () => {
      cancelled = true;
    };
  }, [content, hash]);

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
      {ok === true && <p className="text-xs text-emerald-700">✓ Matches the fingerprint recorded on-chain</p>}
      {ok === false && (
        <p className="rounded bg-rose-50 px-2 py-1 text-xs font-medium text-rose-800">
          ⚠ Does NOT match the on-chain fingerprint. Don&apos;t trust this document.
        </p>
      )}
    </div>
  );
}
