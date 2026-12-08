"use client";

import { useCallback, useState } from "react";
import { explorerTxUrl, type TxResult } from "@trevlora/sdk";
import { useToast } from "@/components/toast";
import { NETWORK } from "./config";
import { explainError, isStaleState } from "./errors";
import { PENDING_TEXT, pendingHash, settle } from "./pending";
import { setTxPhase } from "./tx-status";
import { useWallet } from "./wallet";

/** A transaction that was sent and that the network has not answered for. Repeating it could do it twice. */
export interface Unconfirmed {
  txHash: string;
  explorerUrl?: string;
}

/**
 * Run an on-chain action with a pending flag and success/error toasts.
 * Resolves to `{ value }` on success and `undefined` on failure.
 * Only one action per hook runs at a time; `pending` names the running one.
 * `onStale` runs when the failure means the page was showing old state (for example the
 * freelancer replaced a delivery while the client was reading it), so the page can reload
 * instead of leaving the person to retry the same doomed action.
 *
 * If a transaction is sent but its result is not seen, the action looks it up instead of
 * reporting a failure. If the network still has no answer, `unconfirmed` is set and no new
 * action runs until the person has checked it with `recheck` or dismissed it, so a timeout
 * cannot turn into a second escrow or a second payment.
 */
export function useAction(onDone?: () => void, onStale?: () => void) {
  const toast = useToast();
  const { trevlora } = useWallet();
  const [pending, setPending] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<Unconfirmed | null>(null);

  const run = useCallback(
    async <T,>(key: string, successMessage: string, fn: () => Promise<TxResult<T>>): Promise<{ value: T } | undefined> => {
      if (unconfirmed) {
        toast({ kind: "error", message: PENDING_TEXT.blocked, href: unconfirmed.explorerUrl });
        return undefined;
      }
      setPending(key);
      setTxPhase("preparing");
      try {
        const res = await fn();
        toast({ kind: "success", message: successMessage, href: res.explorerUrl });
        onDone?.();
        return { value: res.value };
      } catch (e) {
        const hash = pendingHash(e);
        if (hash) {
          // Sent, but we never saw the result. Ask the network before saying anything.
          setTxPhase("confirming");
          const settled = settle<T>(await trevlora.waitForTransaction(hash, { timeoutSeconds: 90 }));
          const explorerUrl = explorerTxUrl(NETWORK, hash);
          if (settled.kind === "confirmed") {
            toast({ kind: "success", message: successMessage, href: explorerUrl });
            onDone?.();
            return { value: settled.value };
          }
          if (settled.kind === "failed") toast({ kind: "error", message: PENDING_TEXT.failed, href: explorerUrl });
          else {
            setUnconfirmed({ txHash: hash, explorerUrl });
            toast({ kind: "error", message: PENDING_TEXT.unconfirmed, href: explorerUrl });
          }
          return undefined;
        }
        toast({ kind: "error", message: await explainError(e, NETWORK.rpcUrl) });
        if (isStaleState(e)) onStale?.();
        return undefined;
      } finally {
        setTxPhase("idle");
        setPending(null);
      }
    },
    [toast, trevlora, unconfirmed, onDone, onStale],
  );

  /** Ask the network again about the unconfirmed transaction. Resolves to its value if it went through. */
  const recheck = useCallback(async (): Promise<{ value: unknown } | undefined> => {
    if (!unconfirmed) return undefined;
    setTxPhase("confirming");
    try {
      const settled = settle<unknown>(await trevlora.waitForTransaction(unconfirmed.txHash, { timeoutSeconds: 30 }));
      if (settled.kind === "unconfirmed") {
        toast({ kind: "error", message: PENDING_TEXT.unconfirmed, href: unconfirmed.explorerUrl });
        return undefined;
      }
      setUnconfirmed(null);
      if (settled.kind === "failed") {
        toast({ kind: "error", message: PENDING_TEXT.failed, href: unconfirmed.explorerUrl });
        return undefined;
      }
      toast({ kind: "success", message: "Confirmed. That transaction went through.", href: unconfirmed.explorerUrl });
      onDone?.();
      return { value: settled.value };
    } finally {
      setTxPhase("idle");
    }
  }, [toast, trevlora, unconfirmed, onDone]);

  /** The person has checked and says it did not go through, so a new action may run. */
  const dismissUnconfirmed = useCallback(() => setUnconfirmed(null), []);

  return { run, pending, unconfirmed, recheck, dismissUnconfirmed };
}
