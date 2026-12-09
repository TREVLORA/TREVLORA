"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button } from "./ui";

export interface ConfirmOptions {
  title: string;
  /** Plain explanation, one paragraph. */
  message?: string;
  /** Extra lines under the message, for example what a withdrawal refunds. */
  details?: { label: string; value?: string; emphasis?: boolean }[];
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for something that cannot be undone. */
  tone?: "primary" | "danger";
}

type Ask = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Ask | null>(null);

/**
 * An in-app replacement for `window.confirm`. Browsers can suppress native dialogs (and some
 * wallets' in-app browsers never show them), which would make a "Pay anyway?" check silently
 * answer "no" or, worse, "yes". This uses a modal `<dialog>`, which traps focus, closes on
 * Escape and is announced by screen readers.
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [asked, setAsked] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const ask = useCallback<Ask>(
    (options) =>
      new Promise<boolean>((resolve) => {
        // A second question while one is open cancels the first.
        setAsked((prev) => {
          prev?.resolve(false);
          return { options, resolve };
        });
      }),
    [],
  );

  useEffect(() => {
    const d = dialog.current;
    if (asked && d && !d.open) d.showModal();
  }, [asked]);

  function answer(ok: boolean) {
    asked?.resolve(ok);
    setAsked(null);
    dialog.current?.close();
  }

  const o = asked?.options;
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <dialog
        ref={dialog}
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        // Escape and a click on the backdrop both mean "no".
        onCancel={(e) => {
          e.preventDefault();
          answer(false);
        }}
        onClick={(e) => e.target === dialog.current && answer(false)}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40"
      >
        {o && (
          <div className="space-y-3 p-5">
            <h2 id="confirm-title" className="text-lg font-semibold">
              {o.title}
            </h2>
            {o.message && (
              <p id="confirm-message" className="text-sm text-slate-600">
                {o.message}
              </p>
            )}
            {o.details && o.details.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
                {o.details.map((d, i) => (
                  <li key={i} className={`flex justify-between gap-3 ${d.emphasis ? "font-semibold" : "text-slate-700"}`}>
                    <span>{d.label}</span>
                    {d.value && <span className="shrink-0 tabular-nums">{d.value}</span>}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => answer(false)} autoFocus>
                {o.cancelLabel ?? "Cancel"}
              </Button>
              <Button variant={o.tone === "danger" ? "danger" : "primary"} onClick={() => answer(true)}>
                {o.confirmLabel ?? "Continue"}
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </ConfirmContext.Provider>
  );
}

/** `const confirm = useConfirm(); if (await confirm({ title: "…" })) …` */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm needs a ConfirmProvider");
  return ask;
}
