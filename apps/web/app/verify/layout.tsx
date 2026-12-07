import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Verify a document · Trevlora",
  description: "Check that a text matches the fingerprint recorded on-chain.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
