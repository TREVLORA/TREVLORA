"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Input } from "@/components/ui";
import { CONTRACT_ID, NETWORK } from "@/lib/config";

export default function VerifyPage() {
  const router = useRouter();
  const [id, setId] = useState("");
  const valid = /^\d+$/.test(id.trim()) && Number(id) > 0;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Verify an escrow</h1>
        <p className="text-sm text-slate-600">
          Anyone can check an escrow&apos;s live state on Stellar: who the parties are, how much is locked, and what has been
          paid. No wallet needed.
        </p>
      </div>
      <Card>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) router.push(`/escrows/${id.trim()}`);
          }}
        >
          <div className="flex-1">
            <Field label="Escrow number">
              <Input value={id} onChange={(e) => setId(e.target.value)} inputMode="numeric" placeholder="e.g. 1" />
            </Field>
          </div>
          <Button type="submit" disabled={!valid}>
            Look up
          </Button>
        </form>
      </Card>
      <p className="text-xs text-slate-500">
        Escrows live in the Trevlora contract{" "}
        <a className="font-mono underline" href={`${NETWORK.explorerUrl}/contract/${CONTRACT_ID}`} target="_blank" rel="noreferrer">
          {CONTRACT_ID.slice(0, 8)}…{CONTRACT_ID.slice(-6)}
        </a>{" "}
        on Stellar {NETWORK.name}.
      </p>
    </div>
  );
}
