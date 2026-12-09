import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair, Networks, TransactionBuilder, WebAuth } from "@stellar/stellar-sdk";
import { TrevloraApiError, TrevloraDocs } from "./index.js";

const server = Keypair.random();
const user = Keypair.random();

/** Stubs fetch with a minimal SEP-10 server; records the signed challenge it receives. */
function stubServer() {
  const received: { signed?: string } = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.includes("/auth/challenge")) {
        const tx = WebAuth.buildChallengeTx(server, user.publicKey(), "api.test", 300, Networks.TESTNET, "api.test");
        return json({ transaction: tx, network_passphrase: Networks.TESTNET });
      }
      if (url.endsWith("/auth/token")) {
        received.signed = JSON.parse(init!.body as string).transaction;
        return json({ token: "tok" });
      }
      return json({ error: "Sign in with your wallet first" }, 401);
    }),
  );
  return received;
}

const signedByUser = (xdr: string) => {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  return WebAuth.verifyChallengeTxSigners(xdr, server.publicKey(), Networks.TESTNET, [user.publicKey()], "api.test", "api.test").includes(user.publicKey()) && tx;
};

afterEach(() => vi.unstubAllGlobals());

describe("TrevloraDocs sign-in", () => {
  const make = (signTransaction: ConstructorParameters<typeof TrevloraDocs>[0]["signTransaction"]) =>
    new TrevloraDocs({ apiUrl: "https://api.test", publicKey: user.publicKey(), signTransaction });

  it("signs with a wallet function", async () => {
    const received = stubServer();
    const docs = make(async (xdr) => {
      const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
      tx.sign(user);
      return { signedTxXdr: tx.toXDR() };
    });
    await docs.signIn();
    expect(docs.signedIn).toBe(true);
    expect(signedByUser(received.signed!)).toBeTruthy();
  });

  it("signs with a Signer object", async () => {
    const received = stubServer();
    const docs = make({
      address: user.publicKey(),
      signTransaction: async (xdr: string) => {
        const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
        tx.sign(user);
        return { signedTxXdr: tx.toXDR() };
      },
      signAuthEntry: async () => ({ signedAuthEntry: "" }),
    });
    await docs.signIn();
    expect(signedByUser(received.signed!)).toBeTruthy();
  });

  it("signs with a Keypair", async () => {
    const received = stubServer();
    await make(user).signIn();
    expect(signedByUser(received.signed!)).toBeTruthy();
  });

  it("refuses to sign a transaction that isn't a sign-in challenge", async () => {
    const wallet = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        // A normal transaction with a real sequence number, i.e. one that could move funds.
        const { Account, Operation, Asset } = await import("@stellar/stellar-sdk");
        const tx = new TransactionBuilder(new Account(user.publicKey(), "100"), { fee: "100", networkPassphrase: Networks.TESTNET })
          .addOperation(Operation.payment({ destination: server.publicKey(), asset: Asset.native(), amount: "1" }))
          .setTimeout(60)
          .build();
        return new Response(JSON.stringify({ transaction: tx.toXDR(), network_passphrase: Networks.TESTNET }));
      }),
    );
    await expect(make(wallet).signIn()).rejects.toThrow(/unexpected transaction/);
    expect(wallet).not.toHaveBeenCalled();
  });

  it("read-only mode never opens the wallet", async () => {
    stubServer();
    const wallet = vi.fn();
    await expect(make(wallet).getDocuments(1, { interactive: false })).rejects.toMatchObject({ status: 401 });
    expect(wallet).not.toHaveBeenCalled();
    expect(TrevloraApiError).toBeDefined();
  });
});

describe("TrevloraDocs safeguards", () => {
  it("refuses to sign a challenge for a different network than expected", async () => {
    stubServer();
    const sign = vi.fn();
    const docs = new TrevloraDocs({
      apiUrl: "https://api.test", publicKey: user.publicKey(), signTransaction: sign, networkPassphrase: Networks.PUBLIC,
    });
    await expect(docs.signIn()).rejects.toThrow(/different network/);
    expect(sign).not.toHaveBeenCalled();
  });

  it("reports a request that times out as a 408", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) =>
      new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason))),
    ));
    const docs = new TrevloraDocs({
      apiUrl: "https://api.test", publicKey: user.publicKey(), signTransaction: vi.fn(), timeoutMs: 20,
    });
    await expect(docs.getDocuments(1, { interactive: false })).rejects.toMatchObject({ name: "TrevloraApiError" });
    // Not signed in, so use the unauthenticated path to reach fetch.
    await expect(docs.signIn()).rejects.toMatchObject({ status: 408 });
  });
});

describe("TrevloraDocs sign-out", () => {
  const signedIn = async () => {
    const calls: { url: string; auth?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
      return new Response(JSON.stringify({ ok: true, ended: 2 }), { status: 200 });
    }));
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    storage.setItem(`trevlora:session:https://api.test:${user.publicKey()}`, "tok");
    const docs = new TrevloraDocs({ apiUrl: "https://api.test", publicKey: user.publicKey(), signTransaction: vi.fn(), storage });
    return { docs, calls, store };
  };

  it("forgets the session at once and asks the service to end it", async () => {
    const { docs, calls, store } = await signedIn();
    docs.signOut();
    expect(docs.signedIn).toBe(false);
    expect(store.size).toBe(0);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([{ url: "https://api.test/auth/logout", auth: "Bearer tok" }]);
  });

  it("does not fail when the service can't be reached", async () => {
    const { docs } = await signedIn();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(() => docs.signOut()).not.toThrow();
    expect(docs.signedIn).toBe(false);
  });

  it("signOutEverywhere ends all sessions and forgets this one", async () => {
    const { docs, calls } = await signedIn();
    await docs.signOutEverywhere();
    expect(calls[0].url).toBe("https://api.test/auth/logout-all");
    expect(docs.signedIn).toBe(false);
  });
});

describe("TrevloraDocs deleteMyDocuments", () => {
  it("sends DELETE with the session and returns the count", async () => {
    const seen: { url: string; method?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      seen.push({ url, method: init?.method });
      return new Response(JSON.stringify({ ok: true, deleted: 3 }), { status: 200 });
    }));
    const store = new Map([[`trevlora:session:https://api.test:${user.publicKey()}`, "tok"]]);
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: () => {}, removeItem: () => {} };
    const docs = new TrevloraDocs({ apiUrl: "https://api.test", publicKey: user.publicKey(), signTransaction: vi.fn(), storage });
    expect(await docs.deleteMyDocuments(7)).toBe(3);
    expect(seen).toEqual([{ url: "https://api.test/escrows/7/documents", method: "DELETE" }]);
  });
});

describe("TrevloraDocs indexer reads", () => {
  const docs = () => new TrevloraDocs({ apiUrl: "https://api.test/", publicKey: user.publicKey(), signTransaction: vi.fn() });

  it("asks for a party's escrows without a session", async () => {
    const seen: { url: string; auth: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: (init?.headers as Record<string, string>)?.Authorization });
      return new Response(JSON.stringify({ indexedLedger: 9, escrows: [{ id: 4 }] }), { status: 200 });
    }));
    const out = await docs().indexedEscrows("GABC", { limit: 5 });
    expect(out.escrows).toEqual([{ id: 4 }]);
    expect(seen).toEqual([{ url: "https://api.test/indexer/escrows?party=GABC&limit=5", auth: undefined }]);
  });

  it("reads an escrow's stored events, and throws when the server has no indexer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ events: [{ id: "e1", type: "escrow_funded" }] }), { status: 200 })));
    expect((await docs().indexedEvents(3n))[0].type).toBe("escrow_funded");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "off" }), { status: 503 })));
    await expect(docs().indexedEscrows("GABC")).rejects.toMatchObject({ status: 503 });
  });
});
