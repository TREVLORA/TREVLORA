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
| `createEscrow({ freelancer, token, terms, milestones, arbiter?, reviewPeriod? })` → id | client |
| `setApprovers(id, approvers, threshold)` | client, before funding |
| `fundEscrow(id)` | client |
| `submitMilestone(id, index, delivery)` | freelancer |
| `approveMilestone(id, index, reviewedSubmission)` / `rejectSubmission(id, index)` | client |
| `coApproveMilestone(id, index, reviewedSubmission)` | an extra approver named with `setApprovers` |
| `claimAutoApproval(id, index, submission)` | freelancer, after the review period |
| `claimRefund(id, index)` | client |
| `raiseDispute(id, index)` | either |
| `resolveDispute(id, index, toFreelancer)` | client / freelancer / arbiter |
| `cancelEscrow(id)` | client or freelancer before funding; freelancer only after funding |

`terms` and `delivery` take text, bytes, or a 32-byte hex hash. Only the SHA-256 hash is stored on-chain, so keep the originals somewhere your users can reach.

## Review period and auto-approval

Pass `reviewPeriod` (seconds, up to 90 days) to `createEscrow` and a silent client can no longer block payment: once the period has passed after a submission, the freelancer can call `claimAutoApproval`.

```ts
import { autoApprovalAt, canClaimAutoApproval } from "@trevlora/sdk";

await trevlora.createEscrow({ /* ... */, reviewPeriod: 14 * 24 * 60 * 60 });

const escrow = await trevlora.getEscrow(id);
autoApprovalAt(escrow, 0);                 // Date the freelancer may claim, or null
if (canClaimAutoApproval(escrow, 0)) {     // true once the period has ended
  await trevlora.claimAutoApproval(id, 0, escrow.milestones[0].submission!); // freelancer signs; the client does not need to
}
```

A rejection or resubmission restarts the clock, a dispute freezes the milestone, and without a `reviewPeriod` payment always needs the client. See the [FAQ](faq.md) and [contract reference](smart-contracts.md#review-period-and-auto-approval).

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
  // Pass the submission hash the client actually reviewed. If the freelancer replaced it
  // since, the contract refuses with SubmissionMismatch.
  await trevlora.approveMilestone(id, 0, reviewedSubmission);
} catch (e) {
  if (e instanceof TrevloraError) showToast(e.message); // human-readable; e.code for logic
}
```

### After the wallet signs

Once a transaction is signed, "it threw" no longer means "it didn't happen". Three codes tell the outcomes apart:

| Code | Meaning | Safe to retry? |
|---|---|---|
| `UserRejected` | The wallet declined to sign. Nothing was sent. | Yes |
| `NetworkRejected` | The network refused the transaction. Nothing happened. | Yes |
| `TransactionPending` | It was sent and the result is unknown (a timeout, a dropped connection). It may still land. `error.txHash` is its hash. | **No, check first** |

```ts
try {
  await trevlora.createEscrow(params);
} catch (e) {
  if (e instanceof TrevloraError && e.code === "TransactionPending") {
    // Retrying now could create a second escrow. Ask the network what happened to the first.
    const outcome = await trevlora.waitForTransaction(e.txHash!);
    if (outcome.status === "SUCCESS") escrowId = outcome.returnValue as bigint; // the new id
    else if (outcome.status === "FAILED") { /* included but failed: nothing changed, safe to retry */ }
    else { /* NOT_FOUND after the wait: still unknown. Show the explorer link and let the person decide */ }
  }
}
```

A transaction that was included in a ledger but failed throws `TransactionFailed` with `txHash` set.

## Can the freelancer be paid?

A payout to a classic account fails if the account doesn't exist, and for USDC if it has no authorised trustline. Because the freelancer only finds out when the client approves, check first:

```ts
const check = await trevlora.canReceive(freelancerAddress, usdcContractId(TESTNET));
if (!check.canReceive) console.log(RECIPIENT_MESSAGES[check.problem!]("USDC")); // NoAccount, NoTrustline or NotAuthorized
```

It reports `checked: false` (and `canReceive: true`) for a token it doesn't know how to check, or if the network can't be reached.

## Related tools

- **[`@trevlora/ui`](../packages/ui/README.md)**: React status badges, a wallet button and a milestone list that take the SDK's types.
- **[`@trevlora/cli`](../packages/cli/README.md)**: read-only `trevlora get | list | events | hash` for debugging from a terminal.
- **[Contract events](events.md)** and **[state machine](state-machine.md)**: what to index and which transitions are legal.
- **[Document service API](api-reference.md)**: the HTTP interface behind `TrevloraDocs`.

