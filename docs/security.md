# Security model

> Trevlora has **not** been audited. Testnet only until an independent review is complete.

## Trust assumptions

| Actor | Can | Cannot |
|---|---|---|
| Client | Fund, approve, reject a submission, reclaim undelivered milestones after their deadline, raise a dispute, concede a dispute (pay in full), cancel before funding | Cancel after funding, reclaim a milestone the freelancer submitted, touch other escrows |
| Freelancer | Submit, raise a dispute, cancel before funding, concede a dispute (refund in full), withdraw from the job (refunds unpaid milestones), claim payment after the client's review period (if one was set) | Approve their own work, take more than an approved milestone |
| Extra approver (optional, fixed before funding) | Approve a submitted milestone, which counts toward the threshold the client set | Reject, dispute, refund or cancel, send funds anywhere but to the freelancer, or approve a delivery that was replaced after they looked (`expected_submission`) |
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

- **Freelancer inactivity.** If the freelancer never delivers, the client can take back an undelivered milestone after 30 days in which the freelancer has not funded, submitted or been sent work back (`claim_inactive_refund`). It needs no deadline and never touches a delivered or disputed milestone.
- **Stuck disputes.** A dispute left unresolved for 14 days can be split evenly by the client, the freelancer or the arbiter (`resolve_expired_dispute`). An arbiter who is silent therefore costs the parties at most two weeks, and a party cannot freeze a milestone forever. The even split is a default, not a judgement on who is right: use an arbiter if you want one.
- **Client inactivity.** If the client never reviews a submitted milestone, the freelancer can claim payment after the review period, *if the client set one at creation*. With no review period, or if the client disputes, funds stay locked until a party concedes or the arbiter rules.
- **Auto-approval needs vigilance.** A client who sets a review period must review (approve, reject or dispute) within it. Use a period long enough to be realistic.
- **Arbiter trust.** An arbiter can split a disputed milestone however it decides. Choose one both sides trust, or leave it out.
- **Off-chain terms.** The contract stores only hashes of the agreement and deliveries. The document service (`apps/api`) stores the text. It only accepts text matching the on-chain hash and shows it only to the escrow's parties, and clients re-check every hash, so it can't alter a document unnoticed. Unless the client chose [end-to-end encryption](encryption.md) when creating the escrow, it **can read** them. With encryption on, it holds only encrypted text and never gets the key, but anyone the client gives the key to can read everything in that escrow, and a lost key can't be recovered. Either way, keep your own copy of the originals.
- **Basic rate limiting.** The document service limits sign-in per IP and uploads per wallet, in memory and per process. It is abuse protection, not a guarantee. Add a gateway for shared or stricter limits (see [deployment](deployment.md)).
- **Self-review findings.** A review of the contract found issues to settle before mainnet, such as approval not being bound to a specific submission. See [self-review](self-review.md).
- **Wallet-kit dependencies.** `pnpm audit --prod` (December 2026) reports advisories in packages that only the web app's wallet kit (`@creit.tech/stellar-wallets-kit`) pulls in: `zod`, `uuid`, `stream-json` and `elliptic`. None are used by the API or the contract, and the fixes depend on upstream releases. Re-run the audit before any mainnet launch.
- **Token issuer controls.** An issuer can freeze or, if enabled, claw back escrowed tokens. See [What a token issuer can do](#what-a-token-issuer-can-do-to-escrowed-funds).
- **Storage TTL.** Escrows untouched for about 120 days need their TTL extended or restored.

## What a token issuer can do to escrowed funds

The escrow contract holds real tokens, and the **issuer of a token has powers the contract cannot override**. This applies to every token on the allowlist, and most of all to an issued asset such as USDC. Native XLM has no issuer.

| Issuer power | What happens to an escrow | What the contract does |
|---|---|---|
| **Freeze** the contract's balance, or deauthorize a recipient (revoke authorization on a trustline) | Every payout that touches that balance or recipient fails, so the milestone cannot be released or refunded until the issuer lifts it. The transaction reverts as a whole: no state changes, nothing is paid twice, and nothing is lost. | Nothing. The `transfer` fails and the call returns the error. |
| **Claw back** from the contract's balance (only if the issuer enabled clawback) | The real balance falls below what the escrow's records say is left. Payouts that the remaining balance can still cover succeed, and later ones fail. Whoever is paid first is paid, so the loss lands on whoever is last. | Nothing. The contract's accounting follows what was funded and paid, not the live balance. |
| **Claw back from or freeze a person's account** | The party loses money they already received, or cannot receive more. The escrow itself is not affected. | Not applicable. |

What this means in practice:

- **Trust the issuer, not only Trevlora.** Funds locked in an escrow are only as safe as the token's issuer. The contract's rules protect against the other party and the admin. They do not protect against the issuer.
- **Check the issuer before mainnet.** Whether an asset can be frozen or clawed back is set by flags on the issuer's account (authorization revocable, clawback enabled). Read them on the network you use and record them. Do not assume them from the issuer's name.
- **The allowlist is the only control.** The admin decides which tokens new escrows may use. Keep it short, list only issuers you have checked, and write down why each is there.
- **A recipient who cannot receive blocks a payout.** A freelancer whose account lacks a trustline or is not authorized cannot be paid. The web app warns about this before funding and before approval (see [the backlog](backlog.md), B-32), but only the issuer can fix an authorization.

The contract review records why no code change is made for this ([C-10](reviews/contract-review.md)).

## How long documents are kept

The document service keeps stored terms and deliveries for **730 days after upload**, then deletes them (`RETENTION_DAYS`; `0` keeps them until their author deletes them). A person can delete what they uploaded for an escrow at any time, from the escrow page or with `DELETE /escrows/:id/documents`. Deleting never affects the escrow: the contract holds only fingerprints, and the same text can be uploaded again by anyone who still has it. Keep your own copy of anything you may need after the retention period. Operators should state the period they configure to their users.

## Reporting

See [SECURITY.md](../SECURITY.md).
