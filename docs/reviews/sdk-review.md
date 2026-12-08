# SDK review: integration and transaction handling

**Scope:** `packages/sdk/src` (`client.ts`, `docs.ts`, `events.ts`, `hash.ts`, `amounts.ts`, `errors.ts`), read in full. Read-only review: the behaviour of `@stellar/stellar-sdk` itself (for example what `signAndSend` throws on a polling timeout) was not exercised, so items that depend on it say "verify". Backlog items are `B-nn` in [../backlog.md](../backlog.md).

## What is solid

- Every write simulates first and throws a typed `TrevloraError` before the wallet is asked to sign (`send`, `client.ts`), so contract-rule violations never cost a signature.
- Amounts are strings converted with `BigInt`, with strict parsing and a precision check (`amounts.ts`). Floating point never touches money.
- Hashing accepts text, bytes or a 32-byte hex hash, and both the web app and the API use the same `sha256`.
- `approveMilestone` and `claimAutoApproval` require the delivery hash being approved, which is the SDK half of the contract's `SubmissionMismatch` guard.
- Views use a reader with no account, so an unfunded wallet can still read.
- `TrevloraDocs` refuses to sign a sign-in challenge whose sequence number is not `0`, which keeps a hostile API URL from getting a spendable transaction signed.

## Findings

| # | Severity | Finding |
|---|---|---|
| S-1 | High | Every failure after signing becomes `TransactionFailed`, so "submitted but unconfirmed" looks like "failed" |
| S-2 | Medium | `listEscrows` fails entirely if one escrow read fails, and costs one RPC read per escrow |
| S-3 | Medium | No handling for archived (expired) ledger entries |
| S-4 | Medium | Token decimals are assumed to be 7 |
| S-5 | Low | `EscrowView.id` is a `bigint`, which `JSON.stringify` rejects |
| S-6 | Low | A 64-hex-character text is silently treated as a hash |
| S-7 | Low | No configurable timeouts, fees or retry, and no backoff on RPC rate limits |
| S-8 | Low | Write methods build the transaction before checking for a connected account |
| S-9 | Low | `TrevloraDocs` requests have no timeout, and the challenge's network is not checked |
| S-10 | Low | Create-time limits are checked only by the contract simulation |

### S-1. Ambiguous outcome after signing (high)
`send` wraps anything thrown by `tx.signAndSend()` in `TransactionFailed` (`client.ts:326-330`). That call covers signing, submission and waiting for the result. A wallet rejection, a rejected submission and a polling timeout after the transaction was accepted all look the same to the caller. For a polling timeout the transaction may still land. The caller sees an error, retries, and for `createEscrow` creates a second escrow. The web app then makes it worse: `errors.ts` maps messages containing "timeout" to "Couldn't reach the Stellar network" and messages containing "reject" to "Cancelled in your wallet. Nothing was sent." (see F-6 in the [front-end review](frontend-review.md)).
**Fix:** distinguish three outcomes in the SDK: `Rejected` (wallet, nothing sent), `Failed` (the network rejected it, with the result code) and `Pending` (submitted, outcome unknown, carrying the transaction hash). Add `trevlora.waitForTransaction(hash)`, and make `createEscrow` recoverable by looking up the new escrow if the hash is known. **Verify** what the installed stellar-sdk throws on a timeout before choosing how to detect `Pending`. (B-01)

### S-2. `listEscrows` does not scale or degrade (medium)
`listEscrows` reads ids from newest to oldest with `Promise.all` in batches of 8 and filters by party client-side (`client.ts:268-281`). One failing read, such as an escrow whose entry needs restoring, rejects the whole call, so the dashboard shows "Couldn't load escrows" for everyone who has any escrow after that id. Cost is one simulated RPC call per escrow on every dashboard and landing-page load, and it grows with the total number of escrows on the contract, not the user's own.
**Fix:** short term, catch per-id failures and return the rest with a `skipped` list, cache results by id, and stop when `limit` is reached before reading older pages. Long term, an event indexer with a `party` query (the README roadmap already lists it). (B-02, B-13)

### S-3. Archived entries are not handled (medium)
There is no mention of restoring archived entries anywhere in the SDK or the web app (a search for "restore" and "archiv" finds only the security document). Escrows untouched for about 120 days can archive. Reads and writes against them then fail until the entry is restored. **Verify** how the installed `AssembledTransaction` reports this (it can produce a restore preamble). The SDK should either restore automatically for writes (the user signs one extra transaction) or throw a clear `EscrowArchived` error that tells the caller to restore. (B-03)

### S-4. Hard-coded decimals (medium)
`decimals` defaults to 7 and is a single constructor option, not read from the token. USDC and XLM on Stellar both use 7, so it works today, but `createEscrow` accepts any `token`, and a token with another precision would turn "100" into the wrong amount with no error. **Fix:** read `decimals()` from the token contract once per token and cache it, and refuse tokens whose decimals it cannot read. (B-04)

### S-5. `bigint` in views (low)
`EscrowView.id` is a `bigint`. `JSON.stringify` throws on it ("Do not know how to serialize a BigInt"). This happened while writing the new sandbox script. Either return a string `id` alongside it, or document it and export a `toJSON` helper. (B-14)

### S-6. A 64-hex text is a hash (low)
`toHash32` returns a string of exactly 64 hex characters as a hash without hashing it. A delivery that happens to be exactly 64 hex characters would be recorded as itself, the document service would then hash the text it was given and report a mismatch. The risk is small, but the rule is surprising. Documenting it, or making hash input explicit (`{ hash: "…" }`), removes it. (B-14)

### S-7. Transaction tuning (low)
There is no way to set the transaction timeout, the fee, the number of submission attempts, or an RPC retry with backoff. Testnet and mainnet RPC providers rate-limit, and during fee surges a default-fee transaction can fail. Expose these as options with sensible defaults. (B-05)

### S-8. Account check order (low)
`createEscrow` calls `requireAccount()` first, but `fundEscrow`, `approveMilestone` and the rest build the transaction through the generated client before `send` calls it. With no connected wallet the caller gets whatever the generated client throws for a missing source account, not "connect a wallet". Move the check to the top of each write. (B-14)

### S-9. `TrevloraDocs` network behaviour (low)
`fetch` has no `AbortSignal` timeout, so a hung API hangs the page. `signIn` signs against the `network_passphrase` that the *server* returns. The sequence-0 check makes this harmless today, but the SDK should compare it with its own network and refuse otherwise. (B-05)

### S-10. Limits are only enforced on-chain (low)
The SDK exports `MAX_TITLE_BYTES`, `MAX_TERMS_BYTES` and `MAX_DELIVERY_BYTES`, but `createEscrow` does not check them, the milestone count (20), the review period (90 days) or future deadlines. The contract simulation does catch the contract's own limits, but only after an RPC round trip, and the 50,000-byte terms limit is not a contract rule at all, so an integrator who forgets it records an escrow whose terms cannot be stored. Validate in the SDK and throw the same typed errors. (B-06)

## Integration notes worth documenting

- Two writes from one account at the same time can collide on the sequence number. Serialise them.
- Event history comes from RPC, which keeps about 7 days. Anything older needs an indexer.
- Never share one `Trevlora` instance across wallets: the signer and public key are fixed at construction.
