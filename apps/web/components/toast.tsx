"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { TrevloraError } from "@trevlora/sdk";

interface Toast {
  id: number;
  kind: "success" | "error";
  message: string;
  href?: string;
}

const ToastContext = createContext<((t: Omit<Toast, "id">) => void) | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all, { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), t.kind === "error" ? 9000 : 6000);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg border p-3 text-sm shadow-lg ${
              t.kind === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <p>{t.message}</p>
            {t.href && (
              <a href={t.href} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-medium underline">
                View transaction ↗
              </a>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

export function errorText(e: unknown): string {
  if (e instanceof TrevloraError) return e.message;
  if (e instanceof Error) {
    if (/reject|declin|cancel/i.test(e.message)) return "Request cancelled in your wallet.";
    return e.message.length > 200 ? `${e.message.slice(0, 200)}…` : e.message;
  }
  return "Something went wrong.";
}
