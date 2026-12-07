"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@/lib/wallet";
import { Button, cx } from "./ui";
import { shortAddress } from "./address";
import { useToast, errorText } from "./toast";

const nav = [
  { href: "/", label: "Dashboard" },
  { href: "/escrows/new", label: "New escrow" },
  { href: "/verify", label: "Verify" },
];

/** Reads the URL, so it sits in its own Suspense boundary (required by cacheComponents). */
function NavLinks() {
  const pathname = usePathname();
  return <NavList active={pathname} />;
}

function NavList({ active }: { active?: string }) {
  return (
    <>
      {nav.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          className={cx(
            "rounded-md px-3 py-1.5 text-sm",
            active === n.href ? "bg-slate-100 font-medium text-slate-900" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {n.label}
        </Link>
      ))}
    </>
  );
}

export function Header() {
  const { address, connecting, connect, disconnect } = useWallet();
  const toast = useToast();

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-slate-900">
          <span className="grid size-7 place-items-center rounded-md bg-emerald-600 text-sm font-bold text-white">T</span>
          Trevlora
        </Link>
        <nav className="hidden gap-1 sm:flex">
          <Suspense fallback={<NavList />}>
            <NavLinks />
          </Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 sm:inline">Testnet</span>
          {address ? (
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm text-slate-700" title={address}>
                {shortAddress(address)}
              </span>
              <Button variant="ghost" onClick={disconnect}>
                Disconnect
              </Button>
            </div>
          ) : (
            <Button
              loading={connecting}
              onClick={() => connect().catch((e) => toast({ kind: "error", message: errorText(e) }))}
            >
              Connect wallet
            </Button>
          )}
        </div>
      </div>
      <nav className="flex gap-1 border-t border-slate-100 px-4 py-2 sm:hidden">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className="rounded-md px-2.5 py-1 text-sm text-slate-600">
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
