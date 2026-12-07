# Integration guide

## Install

```bash
pnpm add @trevlora/sdk @stellar/stellar-sdk
```

## Connect

`Trevlora` takes a `publicKey` and a `signTransaction` function. Any Stellar wallet adapter that signs transaction XDR works, for example [Stellar Wallets Kit](https://stellarwalletskit.dev/) or Freighter.

```ts
import { Trevlora, TESTNET, usdcContractId } from "@trevlora/sdk";

const trevlora = new Trevlora({
  contractId: process.env.NEXT_PUBLIC_TREVLORA_CONTRACT_ID!,
  network: TESTNET,
  publicKey,                 // G... of the connected account
  signTransaction,           // (xdr, opts) => Promise<{ signedTxXdr, signerAddress? }>
});
```

For server-side or scripted use with a secret key:

```ts
import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";

const kp = Keypair.fromSecret(process.env.SECRET!);
const trevlora = new Trevlora({ contractId, publicKey: kp.publicKey(), ...basicNodeSigner(kp, TESTNET.networkPassphrase) });
```

## Amounts

Pass human amounts as strings (`"100"`, `"12.5"`). The SDK converts them using the token's 7 decimals and returns amounts as decimal strings. `toBaseUnits` and `fromBaseUnits` are exported if you need raw `i128` values.

## Write calls

Each write simulates first and throws a `TrevloraError` with a `code` (such as `InvalidMilestoneState`) **before** asking the wallet to sign. On success it returns `{ value, txHash, explorerUrl }`.

| Method | Role |
|---|---|
| `createEscrow({ freelancer, token, terms, milestones, arbiter? })` → id | client |
| `fundEscrow(id)` | client |
| `submitMilestone(id, index, delivery)` | freelancer |
| `approveMilestone(id, index)` / `rejectSubmission(id, index)` | client |
| `claimRefund(id, index)` | client |
| `raiseDispute(id, index)` | either |
| `resolveDispute(id, index, toFreelancer)` | client / freelancer / arbiter |
| `cancelEscrow(id)` | see contract rules |

`terms` and `delivery` take text, bytes, or a 32-byte hex hash. Only the SHA-256 hash is stored on-chain, so keep the originals somewhere your users can reach.

## Reads

```ts
const escrow = await trevlora.getEscrow(id);
// { status: "Funded", totalAmount: "500", releasedAmount: "100", milestones: [{ status: "Released", ... }], ... }

const mine = await trevlora.listEscrows({ party: publicKey });
```

`listEscrows` reads every escrow over RPC. That's fine for small deployments. At scale, index the contract events (see [smart-contracts.md](smart-contracts.md#events)).

```ts
const history = await trevlora.getEvents(id);
// [{ type: "escrow_created", data: {...}, txHash, at }, { type: "escrow_funded", ... }, ...]
```

`getEvents` reads contract events from Stellar RPC, which keeps about 7 days of history. The final settlement's `escrow_completed` event always comes after that milestone's payout event.

## Storing terms and deliveries

On-chain you only have hashes. To let the parties read the actual text, run the document service ([`apps/api`](../apps/api/README.md)) and use `TrevloraDocs`:

```ts
import { TrevloraDocs } from "@trevlora/sdk";

const docs = new TrevloraDocs({ apiUrl: "https://api.example.com", publicKey, signTransaction });

// Client, after createEscrow({ terms, ... }): `terms` must be the exact same text
await docs.uploadTerms(escrowId, terms);

// Freelancer, after submitMilestone(id, i, delivery): same exact text
await docs.uploadDelivery(escrowId, i, delivery);

// Any party
const { terms, deliveries } = await docs.getDocuments(escrowId);
```

The first call opens a wallet prompt to sign a free SEP-10 challenge (no transaction is sent), then the session is reused. Pass `storage: sessionStorage` to keep it across reloads, and `getDocuments(id, { interactive: false })` to read without ever prompting.

## Handling errors

```ts
import { TrevloraError } from "@trevlora/sdk";

try {
  await trevlora.approveMilestone(id, 0);
} catch (e) {
  if (e instanceof TrevloraError) showToast(e.message); // human-readable; e.code for logic
}
```
