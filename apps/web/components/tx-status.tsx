"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getTxPhase, getTxPhaseSince, phaseText, subscribeTxPhase, type TxPhase } from "@/lib/tx-status";
import { Spinner } from "./ui";

const idle = (): TxPhase => "idle";

/** Says what an in-flight transaction is waiting for. Renders nothing when idle. */
export function TxStatus() {
  const phase = useSyncExternalStore(subscribeTxPhase, getTxPhase, idle);
  const since = useSyncExternalStore(subscribeTxPhase, getTxPhaseSince, () => 0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    // Tick once a second while something is in flight, so a slow confirmation can say so.
    if (phase === "idle") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const text = phaseText(phase, Math.max(0, Math.floor((now - since) / 1000)));
  if (!text) return null;
  return (
    <div
      role="status"
      className={`pointer-events-auto flex items-start gap-2 rounded-lg border p-3 text-sm shadow-lg ${
        phase === "signing" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-800"
      }`}
    >
      <Spinner className="mt-0.5 shrink-0" />
      <p>{text}</p>
    </div>
  );
}
