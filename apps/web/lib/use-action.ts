"use client";

import { useCallback, useState } from "react";
import type { TxResult } from "@trevlora/sdk";
import { errorText, useToast } from "@/components/toast";

/**
 * Run an on-chain action with a pending flag and success/error toasts.
 * Resolves to `{ value }` on success and `undefined` on failure.
 * Only one action per hook runs at a time; `pending` names the running one.
 */
export function useAction(onDone?: () => void) {
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);

  const run = useCallback(
    async <T,>(key: string, successMessage: string, fn: () => Promise<TxResult<T>>): Promise<{ value: T } | undefined> => {
      setPending(key);
      try {
        const res = await fn();
        toast({ kind: "success", message: successMessage, href: res.explorerUrl });
        onDone?.();
        return { value: res.value };
      } catch (e) {
        toast({ kind: "error", message: errorText(e) });
        return undefined;
      } finally {
        setPending(null);
      }
    },
    [toast, onDone],
  );

  return { run, pending };
}
