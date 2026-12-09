import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Header } from "@/components/header";
import { ConfirmProvider } from "@/components/confirm";
import { ToastProvider } from "@/components/toast";
import { WalletProvider } from "@/lib/wallet";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "@trevlora/ui/styles.css";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Trevlora: milestone escrow on Stellar",
  description:
    "Open-source, non-custodial escrow. Lock funds in a Soroban smart contract and release them milestone by milestone.",
  openGraph: {
    title: "Trevlora: milestone escrow on Stellar",
    description: "Lock funds in a smart contract and release them milestone by milestone.",
    type: "website",
  },
};

export const viewport: Viewport = { themeColor: "#059669" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the init script sets data-theme before React hydrates.
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Without JavaScript nothing would ever reveal, so show everything. */}
        <noscript>
          <style>{".reveal{opacity:1!important;transform:none!important}"}</style>
        </noscript>
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <ToastProvider>
          <ConfirmProvider>
            <WalletProvider>
              <a
                href="#main"
                className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg focus:ring-2 focus:ring-emerald-600"
              >
                Skip to content
              </a>
              <Header />
              <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none">{children}</main>
              <footer className="border-t border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                Trevlora is open source (Apache-2.0). Testnet only, unaudited. Do not use real funds.
              </footer>
            </WalletProvider>
          </ConfirmProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
