"use client";

import { Button, Card } from "@/components/ui";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card className="mx-auto max-w-lg py-10 text-center">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="mt-1 break-words text-sm text-slate-600">
        {error.message || "An unexpected error occurred."} Nothing was sent to the network unless you confirmed it in your wallet.
      </p>
      <Button className="mt-4" onClick={reset}>
        Try again
      </Button>
    </Card>
  );
}
