"use client";

import { useCallback, useState } from "react";
import type { TxResult } from "@trevlora/sdk";
import { useToast } from "@/components/toast";
import { NETWORK } from "./config";
import { explainError, isStaleState } from "./errors";
import { setTxPhase } from "./tx-status";

/**
 * Run an on-chain action with a pending flag and success/error toasts.
 * Resolves to `{ value }` on success and `undefined` on failure.
 * Only one action per hook runs at a time; `pending` names the running one.
 * `onStale` runs when the failure means the page was showing old state (for example the
 * freelancer replaced a delivery while the client was reading it), so the page can reload
 * instead of leaving the person to retry the same doomed action.
 */
export function useAction(onDone?: () => void, onStale?: () => void) {
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);

  const run = useCallback(
    async <T,>(key: string, successMessage: string, fn: () => Promise<TxResult<T>>): Promise<{ value: T } | undefined> => {
      setPending(key);
      setTxPhase("preparing");
      try {
        const res = await fn();
        toast({ kind: "success", message: successMessage, href: res.explorerUrl });
        onDone?.();
        return { value: res.value };
      } catch (e) {
        toast({ kind: "error", message: await explainError(e, NETWORK.rpcUrl) });
        if (isStaleState(e)) onStale?.();
        return undefined;
      } finally {
        setTxPhase("idle");
        setPending(null);
      }
    },
    [toast, onDone, onStale],
  );

  return { run, pending };
}
