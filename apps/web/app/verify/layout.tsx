import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Verify an escrow · Trevlora",
  description: "Look up any escrow on Stellar: parties, locked funds and payments. No wallet needed.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
