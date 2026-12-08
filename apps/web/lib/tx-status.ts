/**
 * Where an on-chain action is right now, so the page can say what the person should do.
 * A tiny external store: the wallet layer and `useAction` write it, `<TxStatus>` reads it.
 */
export type TxPhase = "idle" | "preparing" | "signing" | "confirming";

let phase: TxPhase = "idle";
let since = Date.now();
const listeners = new Set<() => void>();

export function getTxPhase(): TxPhase {
  return phase;
}

/** When the current phase began, in ms since the epoch. */
export function getTxPhaseSince(): number {
  return since;
}

export function setTxPhase(next: TxPhase): void {
  if (next === phase) return;
  phase = next;
  since = Date.now();
  listeners.forEach((l) => l());
}

export function subscribeTxPhase(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What to tell the person for each phase. `null` means say nothing. */
export function phaseText(p: TxPhase, secondsInPhase = 0): string | null {
  switch (p) {
    case "preparing":
      return "Preparing your transaction…";
    case "signing":
      return "Check your wallet and approve the request.";
    case "confirming":
      return secondsInPhase >= 20
        ? "Still confirming. The network is slower than usual. You can keep this page open, or come back and check the escrow."
        : "Confirming on Stellar. This usually takes a few seconds.";
    default:
      return null;
  }
}
