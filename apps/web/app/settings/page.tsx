"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { useToast } from "@/components/toast";
import { clearPrivateData } from "@/lib/local-data";

export default function SettingsPage() {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);

  function clear() {
    const removed = clearPrivateData(localStorage, sessionStorage);
    setConfirming(false);
    toast({
      kind: "success",
      message: removed === 0 ? "There was nothing to clear." : `Cleared ${removed} saved ${removed === 1 ? "item" : "items"} from this browser.`,
    });
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-slate-600">What this browser remembers, and how to forget it.</p>
      </div>

      <Card className="space-y-3">
        <h2 className="font-medium">Clear local data</h2>
        <p className="text-sm text-slate-600">
          This browser keeps agreement and delivery text you wrote until the document service confirms it, and a sign-in to the document
          service while you use the app. Clear them on a shared or borrowed computer.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>Not touched: your escrows on Stellar, and the documents already stored by the document service.</li>
          <li>Text that wasn&apos;t saved to the service yet is lost from here. Download a copy first if you need it.</li>
          <li>Your theme and the wallet you last used are kept.</li>
        </ul>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="danger" onClick={clear}>
              Yes, clear it
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Clear local data
          </Button>
        )}
      </Card>
    </div>
  );
}
