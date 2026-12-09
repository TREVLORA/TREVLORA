# @trevlora/sdk

TypeScript client for [Trevlora](https://github.com/TREVLORA/TREVLORA): non-custodial milestone escrow on Stellar (Soroban). Create escrows, fund them, deliver and approve work, handle disputes, and read live state and history. Works in Node and the browser.

```bash
pnpm add @trevlora/sdk @stellar/stellar-sdk
```

## Quick start

```ts
import { Trevlora, TESTNET, usdcContractId } from "@trevlora/sdk";

// publicKey and signTransaction come from a wallet (e.g. Stellar Wallets Kit) or a Keypair signer
const trevlora = new Trevlora({ contractId, publicKey, signTransaction });

const { value: id } = await trevlora.createEscrow({
  freelancer: "G…",
  token: usdcContractId(TESTNET),
  terms: "Full agreement text. Only its SHA-256 goes on-chain.",
  reviewPeriod: 14 * 24 * 60 * 60, // optional: freelancer can claim after 14 silent days
  milestones: [
    { title: "Design", amount: "100" },
    { title: "Build", amount: "200", deadline: new Date("2027-03-01") },
  ],
});

await trevlora.fundEscrow(id);                          // client
await trevlora.submitMilestone(id, 0, "https://work");  // freelancer
await trevlora.approveMilestone(id, 0, reviewed);      // client: pays in the same transaction, for the delivery reviewed

const escrow = await trevlora.getEscrow(id);            // anyone
```

Writes are simulated first. A contract rule violation throws a `TrevloraError` with a `code` such as `InvalidMilestoneState` before your wallet is asked to sign.

## What's included

| Export | Purpose |
|---|---|
| `Trevlora` | Contract client: `createEscrow`, `fundEscrow`, `submitMilestone`, `approveMilestone`, `rejectSubmission`, `claimAutoApproval`, `claimRefund`, `raiseDispute`, `resolveDispute`, `cancelEscrow`, `getEscrow`, `listEscrows`, `getEvents` |
| `TrevloraDocs` | Client for the optional document service (terms and delivery text, SEP-10 sign-in) |
| `autoApprovalAt`, `canClaimAutoApproval` | When a silent client's review period ends |
| `fetchEscrowEvents` | Read an escrow's events from RPC |
| `toBaseUnits`, `fromBaseUnits` | Convert `"12.5"` to 7-decimal integers and back |
| `sha256`, `contentHash`, `parseHash32` | Fingerprints for terms and deliveries. A string or bytes passed as `terms` or `delivery` is always hashed, even if it looks like a hash. To pass a hash you already have, write `{ hash: "ab12…" }` |
| `TESTNET`, `MAINNET`, `usdcContractId` | Network presets |
| `TrevloraError`, `ERROR_MESSAGES` | Typed errors with readable messages |

## Notes

- **Ids.** `EscrowView.id` is a `bigint`, which `JSON.stringify` cannot serialise. Use `idString` when you need text.
- **Writes need a wallet.** Every write throws "connect a wallet" at once if the client was built without a `publicKey`.

- The contract is unaudited and deployed on **Testnet only**.
- RPC nodes keep about 7 days of events; older history needs your own indexer.
- Amounts are strings in human units (`"100"`), never floats.

Full guide: [docs/integration-guide.md](https://github.com/TREVLORA/TREVLORA/blob/main/docs/integration-guide.md). License: Apache-2.0.
