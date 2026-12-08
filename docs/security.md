# Security model

> Trevlora has **not** been audited. Testnet only until an independent review is complete.

## Trust assumptions

| Actor | Can | Cannot |
|---|---|---|
| Client | Fund, approve, reject a submission, reclaim undelivered milestones after their deadline, raise a dispute, concede a dispute (pay in full), cancel before funding | Cancel after funding, reclaim a milestone the freelancer submitted, touch other escrows |
| Freelancer | Submit, raise a dispute, cancel before funding, concede a dispute (refund in full), withdraw from the job (refunds unpaid milestones), claim payment after the client's review period (if one was set) | Approve their own work, take more than an approved milestone |
| Arbiter (optional, fixed at creation) | Split a **disputed** milestone between client and freelancer | Act on milestones that are not disputed, send funds to anyone else, act on other escrows |
| Admin | Edit the token allowlist for new escrows, hand over the admin role | Move, freeze or redirect any escrowed funds, change existing escrows, upgrade the contract |

## Enforced rules

1. Every privileged call uses `require_auth()` on the address stored in the escrow. Nothing trusts the frontend.
2. Funds only leave through one internal `pay` helper. It pays only the escrow's client or freelancer and rejects any amount greater than the escrow's remaining balance.
3. Milestone state changes are written before tokens move, and terminal states are final, so nothing can be paid twice.
4. A disputed milestone blocks approval, rejection, resubmission, refund and cancellation.
5. Funding checks the contract's actual balance change, so fee-on-transfer or misbehaving tokens are rejected (`TransferMismatch`).
6. Only allowlisted tokens are accepted. Delisting a token never affects escrows that already use it.
7. Deadlines never trigger payouts by themselves. A refund needs the client's signature, a passed deadline, and no delivery ever submitted.
8. Auto-approval only pays a `Submitted`, undisputed milestone after `submitted_at + review_period`, and only with the freelancer's signature. A rejection or resubmission restarts the clock.
9. Arithmetic overflow is checked (`checked_add`), and release builds keep `overflow-checks = true`.

## Known limitations

- **Client inactivity.** If the client never reviews a submitted milestone, the freelancer can claim payment after the review period, *if the client set one at creation*. With no review period, or if the client disputes, funds stay locked until a party concedes or the arbiter rules.
- **Auto-approval needs vigilance.** A client who sets a review period must review (approve, reject or dispute) within it. Use a period long enough to be realistic.
- **Arbiter trust.** An arbiter can split a disputed milestone however it decides. Choose one both sides trust, or leave it out.
- **Off-chain terms.** The contract stores only hashes of the agreement and deliveries. The document service (`apps/api`) stores the text. It only accepts text matching the on-chain hash and shows it only to the escrow's parties, and clients re-check every hash, so it can't alter a document unnoticed. It **can read** them, though: they are not end-to-end encrypted. Keep sensitive material out of terms and deliveries, and keep your own copy of the originals.
- **Basic rate limiting.** The document service limits sign-in per IP and uploads per wallet, in memory and per process. It is abuse protection, not a guarantee. Add a gateway for shared or stricter limits (see [deployment](deployment.md)).
- **Self-review findings.** A review of the contract found issues to settle before mainnet, such as approval not being bound to a specific submission. See [self-review](self-review.md).
- **Wallet-kit dependencies.** `pnpm audit --prod` (December 2026) reports advisories in packages that only the web app's wallet kit (`@creit.tech/stellar-wallets-kit`) pulls in: `zod`, `uuid`, `stream-json` and `elliptic`. None are used by the API or the contract, and the fixes depend on upstream releases. Re-run the audit before any mainnet launch.
- **Storage TTL.** Escrows untouched for about 120 days need their TTL extended or restored.

## Reporting

See [SECURITY.md](../SECURITY.md).
