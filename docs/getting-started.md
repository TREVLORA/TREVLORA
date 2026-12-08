# Getting started

From nothing to a working escrow in your own code, in about ten minutes. Everything runs on Stellar **Testnet** with free test funds.

## 1. Get a sandbox

```bash
git clone https://github.com/TREVLORA/TREVLORA.git && cd TREVLORA
pnpm install
pnpm --filter @trevlora/sdk build
pnpm --filter @trevlora/example-sandbox start
```

This creates a client, a freelancer and an arbiter (funded by Friendbot) and seeds three escrows so you have something to build against straight away:

| Escrow | State | Build your... |
|---|---|---|
| `submitted` | Funded, first milestone delivered | approve and request-changes UI |
| `disputed` | Funded, first milestone frozen, arbiter set | dispute and settlement UI |
| `unfunded` | Created, waiting for the client | fund and cancel UI |

The keys and escrow ids are written to `examples/sandbox/sandbox.json` (gitignored). They are throwaway Testnet keys. Look at a seeded escrow with the CLI:

```bash
pnpm --filter @trevlora/cli start get <id>
```

Run it again whenever you want fresh accounts and escrows.

## 2. Use the SDK

```ts
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Trevlora, TESTNET } from "@trevlora/sdk";

const sandbox = JSON.parse(readFileSync("examples/sandbox/sandbox.json", "utf8"));
const kp = Keypair.fromSecret(sandbox.accounts.client.secret);

const trevlora = new Trevlora({
  contractId: sandbox.contractId,
  publicKey: kp.publicKey(),
  ...basicNodeSigner(kp, TESTNET.networkPassphrase),
});

const escrow = await trevlora.getEscrow(BigInt(sandbox.escrows.submitted));
console.log(escrow.status, escrow.milestones[0].status); // Funded Submitted
```

Writes simulate first and throw a typed `TrevloraError` before anything is signed, so you can try wrong calls safely. The full method list is in the [integration guide](integration-guide.md).

## 3. Add the document service (optional)

The contract stores only hashes. To let parties read the actual terms and deliveries, run the document service and use `TrevloraDocs`:

```bash
pnpm --filter @trevlora/api dev        # http://localhost:8787, no database needed
```

Open `http://localhost:8787/` for a list of endpoints. In code, `TrevloraDocs` does the wallet sign-in (SEP-10) and uploads for you:

```ts
import { TrevloraDocs } from "@trevlora/sdk";

const docs = new TrevloraDocs({ apiUrl: "http://localhost:8787", publicKey: kp.publicKey(), signTransaction: kp });
await docs.uploadTerms(id, "Full agreement text"); // must match the hash the escrow was created with
const { terms, deliveries } = await docs.getDocuments(id);
```

The service only accepts a document whose SHA-256 matches the chain, and only from the right party. Details, limits and error codes: [API reference](api-reference.md).

## 4. See a complete flow

`examples/basic-escrow` runs create, fund, deliver and approve for a $500 three-milestone job. `examples/auto-approval` shows a freelancer claiming payment from a silent client.

```bash
TREVLORA_API_URL=http://localhost:8787 pnpm --filter @trevlora/example-basic-escrow start
```

## 5. Go further

- [Integration guide](integration-guide.md): wallets, amounts, review periods, reads and events
- [Contract reference](smart-contracts.md): every function, error and invariant
- [Security model](security.md): what the contract and the service do and do not guarantee

Everything here is Testnet only and the contract is not independently audited. Do not use real funds.
