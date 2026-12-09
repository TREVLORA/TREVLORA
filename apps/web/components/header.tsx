"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@/lib/wallet";
import { NETWORK } from "@/lib/config";
import { WalletButton } from "@trevlora/ui";
import { cx } from "./ui";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { useToast, errorText } from "./toast";

const nav = [
  { href: "/", label: "Dashboard" },
  { href: "/escrows/new", label: "New escrow" },
  { href: "/verify", label: "Verify" },
  { href: "/settings", label: "Settings" },
];

/** Reads the URL, so it sits in its own Suspense boundary (required by cacheComponents). */
function NavLinks({ mobile }: { mobile?: boolean }) {
  const pathname = usePathname();
  return <NavList active={pathname} mobile={mobile} />;
}

function NavList({ active, mobile }: { active?: string; mobile?: boolean }) {
  return (
    <>
      {nav.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={active === n.href ? "page" : undefined}
          className={cx(
            "rounded-md text-sm",
            // On a phone the links are 44px tall so they are easy to hit.
            mobile ? "flex min-h-11 items-center px-3" : "px-3 py-1.5",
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
  const { address, connecting, connect, disconnect, networkWarning } = useWallet();
  const toast = useToast();

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:gap-6">
        <Link href="/" aria-label="Trevlora home" className="flex min-h-11 items-center gap-2 font-semibold tracking-tight text-slate-900">
          <Logo size={32} />
          <span className="hidden sm:inline">Trevlora</span>
        </Link>
        <nav aria-label="Main" className="hidden gap-1 sm:flex">
          <Suspense fallback={<NavList />}>
            <NavLinks />
          </Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <span className="hidden rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 sm:inline">{NETWORK.name === "mainnet" ? "Mainnet" : "Testnet"}</span>
          <ThemeToggle />
          <WalletButton
            address={address}
            connecting={connecting}
            onConnect={() => connect().catch((e) => toast({ kind: "error", message: errorText(e) }))}
            onDisconnect={disconnect}
          />
        </div>
      </div>
      {networkWarning && (
        <p role="alert" className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          {networkWarning}
        </p>
      )}
      <nav aria-label="Main" className="flex gap-1 border-t border-slate-100 px-2 py-1 sm:hidden">
        <Suspense fallback={<NavList mobile />}>
          <NavLinks mobile />
        </Suspense>
      </nav>
    </header>
  );
}
