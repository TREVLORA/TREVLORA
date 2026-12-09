"use client";

import { useState } from "react";
import type { Unconfirmed } from "@/lib/use-action";
import { Button, Card } from "@/components/ui";
import { useConfirm } from "@/components/confirm";

/**
 * Shown when a transaction was sent but the network hasn't said what happened. It stays until the
 * person has checked, because doing the same thing again could create a second escrow or payment.
 */
export function UnconfirmedNotice({
  unconfirmed,
  onRecheck,
  onDismiss,
}: {
  unconfirmed: Unconfirmed;
  onRecheck: () => Promise<unknown>;
  onDismiss: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const confirm = useConfirm();
  return (
    <Card className="space-y-2 border-amber-300 bg-amber-50" role="alert">
      <h2 className="font-medium text-amber-950">Your last transaction isn&apos;t confirmed yet</h2>
      <p className="text-sm text-amber-900">
        It was sent, but the network hasn&apos;t said whether it went through.{" "}
        <strong>Don&apos;t repeat it yet</strong>, or the same thing could happen twice.{" "}
        {unconfirmed.explorerUrl && (
          <a href={unconfirmed.explorerUrl} target="_blank" rel="noreferrer" className="font-medium underline">
            See it on Stellar Expert ↗
          </a>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          loading={checking}
          onClick={async () => {
            setChecking(true);
            try {
              await onRecheck();
            } finally {
              setChecking(false);
            }
          }}
        >
          Check again
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            const ok = await confirm({
              title: "Did it really not go through?",
              message: "Only continue if the transaction page shows it did not go through. Continuing could repeat it.",
              confirmLabel: "It didn't go through",
              cancelLabel: "Go back",
              tone: "danger",
            });
            if (ok) onDismiss();
          }}
        >
          It didn&apos;t go through, continue
        </Button>
      </div>
    </Card>
  );
}
