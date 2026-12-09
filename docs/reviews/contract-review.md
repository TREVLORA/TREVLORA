# Contract review: function by function

**Not an audit.** This is a second internal read of `contracts/escrow/src/{lib,storage,types,events}.rs`, written down so an external auditor starts from our questions. It builds on [self-review.md](../self-review.md) (findings 1 to 12) and only lists what that document does not already cover. The review was read-only: the test suite was not re-run, and no claim here has been fuzzed.

Backlog items are referenced as `B-nn` in [../backlog.md](../backlog.md).

## Function table

"Auth" is who must sign. "Guards" are the state checks before any effect.

| Function | Auth | Guards | Effects | Notes |
|---|---|---|---|---|
| `__constructor` | deployer | none | sets admin, allowlist | Runs once. No validation of the token list, which is the deployer's own choice. |
| `admin`, `pending_admin`, `is_token_allowed` | none | none | none (views) | `is_token_allowed` extends the entry's TTL as a side effect, but only when the call is a real transaction. |
| `propose_admin` | admin | none | writes `PendingAdmin` | Emits `admin_proposed` (C-3, fixed). Calling again replaces the pending address. |
| `accept_admin` | proposed admin | pending exists | swaps admin, clears pending | Emits `admin_changed` (C-3, fixed). |
| `set_token_allowed` | admin | none | add or remove token | Emits an event. Does not touch existing escrows, so delisting cannot trap funds. See C-8 for the TTL side. |
| `create_escrow` | client | parties distinct, arbiter distinct, token allowed, review period ≤ 90d, 1 to 20 milestones, title 1 to 128 bytes, amount > 0, deadline in the future, `checked_add` on the total | stores escrow in `Created`, bumps instance | Only the client signs. The freelancer and arbiter never consent on-chain (C-2). |
| `fund_escrow` | client | status `Created` | pulls `total_amount`, checks the balance delta, sets `Funded` | Fee-on-transfer tokens rejected by the delta check. All-or-nothing, no partial funding. |
| `submit_milestone` | freelancer | escrow `Funded`, milestone `Pending` or `Submitted` | stores hash and `submitted_at` | May replace a pending submission. Milestones are independent: no required order. Accepted after the deadline (self-review 6). |
| `reject_submission` | client | `Submitted` | back to `Pending`, clears submission | Clearing it is what re-enables the deadline refund (self-review 2). |
| `approve_milestone` | client | escrow `Funded`, submission matches `expected_submission` | pays freelancer, may complete the escrow | `check_submission` passes when the milestone is not `Submitted`, then `release_milestone` fails with `InvalidMilestoneState`. The order is safe but the error precedence is subtle. |
| `claim_auto_approval` | freelancer | review period set, `Submitted`, hash matches, `submitted_at + period` reached | pays freelancer | Emits `milestone_auto_approved` before `milestone_released`. The overflow is an error, not a wrap. |
| `claim_refund` | client | `Pending`, no submission, deadline set and passed | refunds the milestone | Uses `<=`, so the exact deadline second is not yet refundable. |
| `raise_dispute` | client or freelancer | `Pending` or `Submitted` | freezes the milestone | Either side can freeze at will (C-1, self-review 3). |
| `resolve_dispute` | client, freelancer or arbiter | `Disputed`, 0 ≤ amount ≤ milestone | splits and pays | Client may only pay in full, freelancer only refund in full, arbiter any split. Status is set before payout and `pay` refuses to exceed `remaining()`. |
| `cancel_escrow` | client or freelancer (`Created`), freelancer only (`Funded`) | no `Disputed` milestone | refunds `Pending` and `Submitted`, status `Cancelled` | A freelancer who cancels forfeits a delivery that is waiting for review. A funded client now has `claim_inactive_refund` (C-1, fixed). |
| `get_escrow`, `get_milestone`, `escrow_count` | none | none | none | `get_escrow` bumps TTL only when sent as a transaction. |
| `pay` (internal) | n/a | `0 < amount ≤ remaining()` | updates released or refunded, then transfers | One path for every payout, and the recipient is always the client or freelancer. |
| `finish_if_done` (internal) | n/a | all milestones terminal | status `Completed`, final event | Called after the milestone's own event, so `escrow_completed` is always last. |

## What held up on this pass

- Every state-changing function calls `require_auth` on the right address, and `raise_dispute`, `resolve_dispute` and `cancel_escrow` also check that `caller` is a party before using the role.
- All token movement goes through `fund_escrow` (in) and `pay` (out). No other `transfer` call exists.
- State is written before the outbound transfer where it matters (`resolve_dispute`, `claim_refund`), and a failed transfer reverts the whole transaction anyway.
- Integer handling uses `checked_add` for the total and the review-period due time. The `after - before` subtraction in `fund_escrow` is a plain `i128` subtraction, which cannot realistically overflow with a real token, but it is worth a `checked_sub` for an auditor's peace of mind (C-9).
- Storage per escrow is bounded: 20 milestones × (128-byte title plus fixed fields), well inside one entry.

## Findings

| # | Severity | Finding |
|---|---|---|
| C-1 | Medium | A funded client with an absent freelancer, no arbiter and no deadlines has no way out |
| C-2 | Medium | "Agreed" arbiter and freelancer are not agreements on-chain: only the client signs |
| C-3 | Low | Admin handover emits no events, and `escrow_created` omits the arbiter, review period and terms hash |
| C-4 | Low | Anyone can name anyone as freelancer or arbiter, so unsolicited escrows appear in their lists |
| C-5 | Low | There is no public keep-alive for an escrow's storage rent |
| C-6 | Low | A dispute has no timeout and an arbiter has no liveness requirement |
| C-7 | Info | Milestones can be submitted in any order |
| C-8 | Low | A token on the allowlist can silently expire if no escrow uses it for about 120 days |
| C-9 | Info | `fund_escrow` subtracts balances without `checked_sub` |
| C-10 | Info | A token issuer can freeze or claw back escrowed funds, and the contract cannot prevent it |

### C-1. A funded client with an absent freelancer has no exit (medium)
**Fixed (B-08):** `claim_inactive_refund` lets the client take back an undelivered milestone after 30 days without freelancer activity. The text below describes the issue as found.

After funding, only the freelancer can call `cancel_escrow`. The client's other exits are the deadline refund (needs a deadline) or a dispute that the freelancer concedes (or an arbiter rules on). If the freelancer disappears, no milestone has a deadline and there is no arbiter, the funds are locked until the freelancer returns. The client can raise a dispute, but without an arbiter the client's only resolution is to pay the freelancer in full.
[security.md](../security.md) covers an inactive *client* but not an inactive *freelancer*, and self-review finding 3 covers disputes, not this.
**Options:** warn on the create form when there is no deadline and no arbiter (cheap, B-07); or let the client cancel the `Pending` milestones with no submission after the funded escrow has seen no activity for a set period (a contract change, B-08, which needs a redeploy and a new audit pass).

### C-2. Consent is assumed, not enforced (medium)
The README says disputes can be split "unless both agreed on an arbiter up front", and the contract comments say the arbiter was "accepted when the escrow was created". Only `client.require_auth()` runs in `create_escrow`. A client can name an arbiter the freelancer has never heard of (a friend, for example). That arbiter can award a disputed milestone entirely to the client. The freelancer's only protection is to read the escrow and decline to start work, which the UI does not prompt for.
**Options:** show the arbiter prominently and ask the freelancer to confirm before the funding banner clears (B-09, front end only); or add an on-chain `accept` step that the freelancer (and arbiter) sign before `fund_escrow` is allowed (a contract change). At minimum, reword the README and docs so they do not say "agreed".

### C-3. Missing events (low)
`propose_admin` and `accept_admin` publish nothing, so a monitoring job cannot alert on an admin handover without polling `admin()`. `EscrowCreated` carries the client, freelancer, token and total, but not the arbiter, review period or terms hash, so an indexer needs a second read per escrow. Adding fields changes the event shape, so it belongs in the next contract revision (B-10), with [events.md](../events.md) updated.

### C-4. Unsolicited escrows (low)
`create_escrow` does not need the freelancer's or arbiter's consent. Any account can be named, and the escrow then shows up in that account's dashboard (the party filter lists any escrow where it appears). Titles are free text up to 128 bytes. No funds are at risk, because only the creator can fund it, but it is a spam and phishing surface (a title such as "Claim your reward at ..."). **Mitigation:** a "needs your acceptance" state in the UI, hiding unfunded escrows you did not create behind a filter, and treating titles as untrusted text (B-11).

### C-5. No public keep-alive (low)
TTL is extended whenever `load_escrow` runs inside a submitted transaction, so anyone can keep an escrow alive by sending a `get_escrow` transaction, but that is a quirk, not an interface. The funded balance lives in the token contract's own entry, which this contract does not extend. A small `extend_ttl(escrow_id)` function, plus a keeper script, would be cleaner. Added in B-12 (`extend_ttl`, `extend_token`, `scripts/keeper.sh`). Today [security.md](../security.md) only says expired escrows "need their TTL extended or restored".

### C-6. No timeout on disputes or arbiter silence (low)
**Fixed (B-08):** `resolve_expired_dispute` splits a dispute evenly after 14 days. The text below describes the issue as found.

Either party can always end a dispute by conceding, so funds are never permanently stuck while both parties exist. But an arbiter who stops responding cannot be replaced, and a party who refuses to concede keeps the milestone frozen. This is the same trade-off as self-review 3. A timeout after which an unresolved dispute can be split evenly or refunded would close it, at the cost of a new rule to audit (B-08).

### C-7. Any milestone order (info)
`submit_milestone` does not require earlier milestones to be settled. That is a reasonable product choice, and the web app presents them in order. Documentation should say so, since a client might assume sequential release.

### C-8. Allowlist entries expire (low)
`AllowedToken` is a persistent entry. `is_token_allowed` extends its TTL only when the token is allowed and the call is a real transaction, which `create_escrow` is. If nobody creates an escrow in that token for about 120 days, the entry can lapse and the token silently stops being creatable until the admin re-adds it. It affects availability only, not funds. A keeper that calls `is_token_allowed` as a transaction periodically avoids it (B-12).

### C-9. Unchecked subtraction (info)
`after - before` in `fund_escrow` should be `after.checked_sub(before)` returning `TransferMismatch`. No known token can trigger an overflow here. It costs nothing to remove the question for an auditor.

### C-10. Issuer powers over escrowed funds (info)
A token issuer can freeze the contract's balance, deauthorize a recipient, or (if clawback is enabled on the asset) take tokens back. `pay` moves state first and then calls `transfer`; a failed transfer reverts the whole invocation, so a freeze cannot corrupt the records or cause a double payment. A clawback makes the real balance smaller than `remaining()`, so later payouts fail and the first-paid party is the one who is made whole.

**Decision: no contract change.** The contract has no honest way to detect or undo an action by the issuer, and any "rescue" path would be a new way to move funds. Adding a pre-transfer balance check would only change which call fails. The mitigations are outside the contract: the allowlist policy, the recipient check in the SDK and web app (B-32), and the documentation in [security.md](../security.md). The auditor is asked in question 2 to confirm this.

## Questions for the external auditor

1. Is the "last event is `escrow_completed`" ordering relied on by any consumer in a way that makes reordering a breaking change?
2. Is there any token behaviour on the allowlist (USDC issuer freeze or clawback of the contract's balance) that could leave `remaining()` higher than the real balance, beyond what [C-10](#c-10-issuer-powers-over-escrowed-funds-info) and [security.md](../security.md) describe? We decided against a contract change; please confirm.
3. Does `cancel_escrow` by the freelancer with a `Submitted` milestone match what both parties would expect, given the delivery is refunded rather than paid?
4. Are the storage rent assumptions (30-day threshold, 120-day bump) right for mainnet's maximum entry TTL?
