import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { EscrowWorkspace } from "./workspace";

export default function EscrowPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Loading escrow…
        </div>
      }
    >
      <EscrowWorkspace />
    </Suspense>
  );
}
