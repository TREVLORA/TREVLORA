"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Trevlora, TrevloraDocs } from "@trevlora/sdk";
import { clearSessions } from "./local-data";
import { networkProblem, parseSavedWallet } from "./wallet-state";
import { API_URL, CONTRACT_ID, NETWORK } from "./config";
import { setTxPhase } from "./tx-status";

type Kit = typeof import("@creit.tech/stellar-wallets-kit").StellarWalletsKit;

interface WalletState {
  address: string | null;
  connecting: boolean;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  /** Set when the wallet reports a different network than the app uses. */
  networkWarning: string | null;
  /** Client bound to the connected wallet (read-only when disconnected). */
  trevlora: Trevlora;
  /** Document service client for the connected wallet; null when disconnected. */
  docs: TrevloraDocs | null;
}

const WalletContext = createContext<WalletState | null>(null);
const STORAGE_KEY = "trevlora:wallet";

let kitPromise: Promise<Kit> | null = null;
let unsubscribe: (() => void) | null = null;

/** The kit touches `window`, so load and initialise it only in the browser. */
function loadKit(selectedWalletId?: string): Promise<Kit> {
  kitPromise ??= (async () => {
    const [{ StellarWalletsKit, Networks }, { defaultModules }] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
    ]);
    StellarWalletsKit.init({
      modules: defaultModules(),
      network: NETWORK.name === "mainnet" ? Networks.PUBLIC : Networks.TESTNET,
      selectedWalletId,
    });
    return StellarWalletsKit;
  })();
  return kitPromise;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [networkWarning, setNetworkWarning] = useState<string | null>(null);
  const docsRef = useRef<TrevloraDocs | null>(null);

  /** Follow the wallet: a switched account or network must change the page, not just the next signature. */
  const follow = useCallback(async (kit: Kit) => {
    const { KitEventType } = await import("@creit.tech/stellar-wallets-kit");
    unsubscribe?.();
    unsubscribe = kit.on(KitEventType.STATE_UPDATED, (e) => {
      const { address: next, networkPassphrase } = e.payload;
      // No address means the wallet locked or disconnected: stop acting as that account.
      setAddress(next ?? null);
      setNetworkWarning(networkProblem(NETWORK.networkPassphrase, networkPassphrase, NETWORK.name));
    });
  }, []);

  // Reconnect silently to the wallet used last time.
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return;
    const saved = parseSavedWallet(raw);
    if (!saved) {
      // A damaged value must not stop the app starting.
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    loadKit(saved.walletId)
      .then(async (kit) => {
        // getAddress() only reads the kit's in-memory state, which is empty after a reload.
        const { address } = await kit.fetchAddress();
        setAddress(address);
        await follow(kit);
      })
      .catch(() => localStorage.removeItem(STORAGE_KEY));
  }, [follow]);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      const kit = await loadKit();
      const { address } = await kit.authModal();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ walletId: kit.selectedModule.productId }));
      setAddress(address);
      await follow(kit);
    } finally {
      setConnecting(false);
    }
  }, [follow]);

  const disconnect = useCallback(async () => {
    if (kitPromise) await (await kitPromise).disconnect().catch(() => {});
    localStorage.removeItem(STORAGE_KEY);
    // End the session on the service too, so a copy of the token stops working.
    docsRef.current?.signOut();
    // A document-service sign-in is private to the person who made it. Don't leave it for the next one.
    clearSessions(sessionStorage);
    unsubscribe?.();
    unsubscribe = null;
    setNetworkWarning(null);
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

  // Read only when disconnecting, so it is enough to keep it current after each render.
  useEffect(() => {
    docsRef.current = docs;
  }, [docs]);

  const value = useMemo(
    () => ({ address, connecting, connect, disconnect, networkWarning, trevlora, docs }),
    [address, connecting, connect, disconnect, networkWarning, trevlora, docs],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}
