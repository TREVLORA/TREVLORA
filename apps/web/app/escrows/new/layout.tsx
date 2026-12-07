import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create an escrow · Trevlora",
  description: "Set the milestones, amounts, deadlines and review period for a new escrow.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
