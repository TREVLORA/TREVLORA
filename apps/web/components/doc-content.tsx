"use client";

import { useEffect, useState } from "react";
import { sha256, type DocumentKind } from "@trevlora/sdk";
import { showDocument, type Shown } from "@/lib/doc-view";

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
export function DocContent({
  content,
  onChain,
  docKey = null,
  kind = "terms",
  onNeedKey,
}: {
  content: string;
  onChain: string | null;
  /** The escrow's document key, for an encrypted document. */
  docKey?: string | null;
  kind?: DocumentKind;
  /** Called with a key the person pasted, when the document is locked. */
  onNeedKey?: (key: string) => boolean;
}) {
  const [ok, setOk] = useState<boolean | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [typed, setTyped] = useState("");
  const [badKey, setBadKey] = useState(false);
  useEffect(() => {
    let cancelled = false;
    showDocument(content, docKey, kind).then((s) => !cancelled && setShown(s));
    return () => {
      cancelled = true;
    };
  }, [content, docKey, kind]);
  useEffect(() => {
    if (onChain === null) return;
    let cancelled = false;
    sha256(content).then((h) => !cancelled && setOk(h.toString("hex") === onChain));
    return () => {
      cancelled = true;
    };
  }, [content, onChain]);

  const text = shown?.state === "plain" || shown?.state === "opened" ? shown.text : null;
  const url = text === null ? null : safeUrl(text);
  return (
    <div className="space-y-1">
      {shown === null && <p className="text-sm text-slate-500">Loading…</p>}
      {shown?.state === "locked" && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            <strong>This document is encrypted.</strong> Open the link the client sent you, or paste the escrow&apos;s key here. The key stays in this browser.
          </p>
          {onNeedKey && (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setBadKey(!onNeedKey(typed));
              }}
            >
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label="Document key"
                placeholder="Paste the key"
                className="min-w-0 flex-1 rounded border border-amber-300 bg-white px-2 py-1 font-mono text-xs"
              />
              <button type="submit" className="rounded bg-amber-700 px-3 py-1 text-xs font-medium text-white">
                Unlock
              </button>
              {badKey && <p role="alert" className="w-full text-xs text-rose-700">That doesn&apos;t look like a key.</p>}
            </form>
          )}
        </div>
      )}
      {shown?.state === "failed" && (
        <p role="alert" className="rounded bg-rose-50 px-2 py-1 text-sm text-rose-800">
          Couldn&apos;t open this document: {shown.reason}. Check you have the right key for this escrow.
        </p>
      )}
      {text !== null &&
        (url ? (
          <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sm text-emerald-700 underline">
            {text.trim()} ↗
          </a>
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{text}</p>
        ))}
      {shown?.state === "opened" && <p className="text-xs text-slate-500">🔒 Encrypted end to end. The document service only holds the encrypted text.</p>}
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
