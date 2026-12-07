import Link from "next/link";
import { Card } from "@/components/ui";

export default function NotFound() {
  return (
    <Card className="mx-auto max-w-lg py-10 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="mt-1 text-sm text-slate-600">That page doesn&apos;t exist. Escrow links look like /escrows/12.</p>
      <Link href="/" className="mt-4 inline-block text-sm font-medium text-emerald-700 hover:underline">
        Back to the dashboard
      </Link>
    </Card>
  );
}
