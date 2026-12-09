"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Trevlora, TrevloraDocs } from "@trevlora/sdk";
import { clearSessions } from "./local-data";
import { API_URL, CONTRACT_ID, NETWORK } from "./config";
import { setTxPhase } from "./tx-status";

type Kit = typeof import("@creit.tech/stellar-wallets-kit").StellarWalletsKit;

interface WalletState {
  address: string | null;
  connecting: boolean;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  /** Client bound to the connected wallet (read-only when disconnected). */
  trevlora: Trevlora;
  /** Document service client for the connected wallet; null when disconnected. */
  docs: TrevloraDocs | null;
}

const WalletContext = createContext<WalletState | null>(null);
const STORAGE_KEY = "trevlora:wallet";

let kitPromise: Promise<Kit> | null = null;

/** The kit touches `window`, so load and initialise it only in the browser. */
function loadKit(selectedWalletId?: string): Promise<Kit> {
  kitPromise ??= (async () => {
    const [{ StellarWalletsKit, Networks }, { defaultModules }] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
    ]);
    StellarWalletsKit.init({
      modules: defaultModules(),
      network: Networks.TESTNET,
      selectedWalletId,
    });
    return StellarWalletsKit;
  })();
  return kitPromise;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  // Reconnect silently to the wallet used last time.
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    const { walletId } = JSON.parse(saved) as { walletId: string };
    loadKit(walletId)
      .then(async (kit) => {
        // getAddress() only reads the kit's in-memory state, which is empty after a reload.
        const { address } = await kit.fetchAddress();
        setAddress(address);
      })
      .catch(() => localStorage.removeItem(STORAGE_KEY));
  }, []);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      const kit = await loadKit();
      const { address } = await kit.authModal();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ walletId: kit.selectedModule.productId }));
      setAddress(address);
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    if (kitPromise) await (await kitPromise).disconnect().catch(() => {});
    localStorage.removeItem(STORAGE_KEY);
    // A document-service sign-in is private to the person who made it. Don't leave it for the next one.
    clearSessions(sessionStorage);
    setAddress(null);
  }, []);

  const trevlora = useMemo(
    () =>
      new Trevlora({
        contractId: CONTRACT_ID,
        network: NETWORK,
        publicKey: address ?? undefined,
        signTransaction: address
          ? async (xdr) => {
              const kit = await loadKit();
              setTxPhase("signing");
              const signed = await kit.signTransaction(xdr, {
                networkPassphrase: NETWORK.networkPassphrase,
                address,
              });
              // Signed: from here the network is the one we are waiting for.
              setTxPhase("confirming");
              return signed;
            }
          : undefined,
      }),
    [address],
  );

  const docs = useMemo(
    () =>
      address
        ? new TrevloraDocs({
            apiUrl: API_URL,
            networkPassphrase: NETWORK.networkPassphrase,
            publicKey: address,
            storage: sessionStorage,
            signTransaction: async (xdr, opts) => {
              const kit = await loadKit();
              // Signing in to the document service is also a wallet prompt, with nothing to confirm after it.
              setTxPhase("signing");
              try {
                return await kit.signTransaction(xdr, { networkPassphrase: NETWORK.networkPassphrase, address, ...opts });
              } finally {
                setTxPhase("idle");
              }
            },
          })
        : null,
    [address],
  );

  const value = useMemo(
    () => ({ address, connecting, connect, disconnect, trevlora, docs }),
    [address, connecting, connect, disconnect, trevlora, docs],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}
