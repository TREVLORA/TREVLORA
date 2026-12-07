# Security model

> Trevlora has **not** been audited. Testnet only until an independent review is complete.

## Trust assumptions

| Actor | Can | Cannot |
|---|---|---|
| Client | Fund, approve, reject a submission, reclaim undelivered milestones after their deadline, raise a dispute, concede a dispute (pay in full), cancel before funding | Cancel after funding, reclaim a milestone the freelancer submitted, touch other escrows |
| Freelancer | Submit, raise a dispute, concede a dispute (refund in full), withdraw from the job (refunds unpaid milestones) | Approve their own work, take more than an approved milestone |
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
8. Arithmetic overflow is checked (`checked_add`), and release builds keep `overflow-checks = true`.

## Known limitations

- **Client inactivity.** If the client never reviews a submitted milestone, the freelancer can raise a dispute. Without an arbiter, the funds stay locked until one party concedes. A review-period auto-approval is on the roadmap.
- **Arbiter trust.** An arbiter can split a disputed milestone however it decides. Choose one both sides trust, or leave it out.
- **Off-chain terms.** The contract stores only hashes of the agreement and deliveries. The document service (`apps/api`) stores the text. It only accepts text matching the on-chain hash and shows it only to the escrow's parties, and clients re-check every hash, so it can't alter a document unnoticed. It **can read** them, though: they are not end-to-end encrypted. Keep sensitive material out of terms and deliveries, and keep your own copy of the originals.
- **Storage TTL.** Escrows untouched for about 120 days need their TTL extended or restored.

## Reporting

See [SECURITY.md](../SECURITY.md).
