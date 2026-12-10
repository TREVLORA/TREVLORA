# Escrow contract reference

Source: [`contracts/escrow/src/lib.rs`](../contracts/escrow/src/lib.rs). One contract instance holds many escrows, keyed by a sequential `u64` id.

## State

An **escrow** has an overall status, and each of its **milestones** has its own status. They are stored separately because milestones in one escrow can be at different stages.

```
Escrow:     Created ──fund──▶ Funded ──(all milestones terminal)──▶ Completed
               │                 │
               └──cancel──▶ Cancelled ◀──cancel (freelancer)──┘

Milestone:  Pending ──submit──▶ Submitted ──approve──▶ Released
              ▲  │                │  │
              │  │                │  └─reject──▶ Pending
              │  │                └─dispute──▶ Disputed ──resolve──▶ Resolved
              │  └─dispute──▶ Disputed
              └─(deadline passed, never submitted) claim_refund ──▶ Refunded
              └─(30 days of freelancer silence) claim_inactive_refund ──▶ Refunded
```

`Released`, `Refunded` and `Resolved` are terminal.

## Extra approvers

By default the client alone approves a milestone. Before funding, the client can call `set_approvers` to name up to 5 other accounts and a threshold: how many approvals, in total, a milestone needs before it is paid. The client counts as one, so a threshold of 2 with one extra approver means both must approve, and a threshold of 1 means any one of them can pay.

- Approvals are kept per milestone and refer to one delivery. They are cleared when the freelancer submits again or the client sends the work back, so nobody's approval can pay for a delivery they did not see (`expected_submission` is checked as well).
- Approvers can only approve. They cannot reject, dispute, refund, cancel or send money anywhere: a release always goes to the freelancer.
- The rule is fixed once the escrow is funded. The freelancer can read it on-chain before then and cancel instead of accepting it.
- It does not weaken the freelancer's other protections: the review period still lets the freelancer claim payment if nobody approves, and disputes work as before. An escrow with no review period, a high threshold and approvers who never answer can leave a milestone unpaid until it is disputed, so the freelancer should check this before starting.

## Review period and auto-approval

A client can set a review period when creating an escrow. It protects freelancers from a client who goes silent. For each submission the contract records `submitted_at`. Once `submitted_at + review_period` has passed (inclusive), the freelancer can call `claim_auto_approval` to be paid. Details:

- It is the **client's choice** at creation, visible to the freelancer before any work starts. With no review period (`0`) payment always needs the client's approval.
- A rejection or a resubmission restarts the clock.
- `claim_auto_approval` names the submission being claimed. If the freelancer replaced it after you looked, the call fails with `SubmissionMismatch`.
- Until the freelancer actually claims, the client can still approve, reject or dispute.
- A dispute freezes the milestone, so a client who disagrees can always stop auto-approval by raising one in time.
- The event order is `milestone_auto_approved`, `milestone_released`, then `escrow_completed` on the final milestone.

## Functions

| Function | Signed by | Effect |
|---|---|---|
| `__constructor(admin, allowed_tokens)` | deployer | Sets the admin and the initial token allowlist |
| `create_escrow(client, freelancer, token, arbiter?, terms_hash, review_period, milestones)` | client | Records the agreement (1–20 milestones). `review_period` is in seconds (0 = off, max 90 days). No funds move |
| `set_approvers(id, approvers, threshold)` | client | Only while `Created`. Names up to 5 extra approvers (never the client, freelancer or arbiter, no repeats) and the approvals a milestone needs, `1` to `approvers + 1`, the client counting as one. Can be changed until the escrow is funded, so the freelancer sees the rule before any money is locked and can `cancel_escrow` instead |
| `fund_escrow(id)` | client | Transfers the total amount into the contract and checks the received balance |
| `submit_milestone(id, i, hash)` | freelancer | `Pending`/`Submitted` → `Submitted` |
| `reject_submission(id, i)` | client | `Submitted` → `Pending`. Clears the rejected submission, so a milestone that was never delivered acceptably can be refunded after its deadline |
| `claim_auto_approval(id, i, expected_submission)` | freelancer | `Submitted` → `Released` once `submitted_at + review_period` has passed, whatever the approvals. Needs a review period; blocked for disputed milestones |
| `approve_milestone(id, i, expected_submission)` | client | Records the client's approval. With no extra approvers (threshold 1) that pays at once: `Submitted` → `Released`. Otherwise it pays when the threshold is reached. Fails with `SubmissionMismatch` if the delivery was replaced after the client reviewed it, and `AlreadyApproved` if the client already approved this delivery |
| `co_approve_milestone(id, i, approver, expected_submission)` | a named approver | The same for an extra approver. `Unauthorized` for anyone not named. Pays when the threshold is reached |
| `claim_refund(id, i)` | client | `Pending`, deadline passed, never submitted → `Refunded` |
| `raise_dispute(id, i, caller)` | client or freelancer | `Pending`/`Submitted` → `Disputed` |
| `claim_inactive_refund(id, i)` | client | `Pending`, never submitted, and 30 days since the freelancer side last acted (funding, a submission, or a rejection) → `Refunded`. No deadline needed |
| `resolve_expired_dispute(id, i, caller)` | client, freelancer or arbiter | `Disputed` for 14 days or more → `Resolved`, split evenly (an odd unit goes to the client) |
| `resolve_dispute(id, i, caller, to_freelancer)` | client (full payment only), freelancer (full refund only), or arbiter (any split) | `Disputed` → `Resolved` |
| `cancel_escrow(id, caller)` | client or freelancer if `Created`; freelancer if `Funded` | Refunds all `Pending`/`Submitted` milestones; blocked while any is `Disputed` |
| `set_token_allowed(token, bool)` | admin | Allowlist for **new** escrows. Existing escrows are unaffected |
| `propose_admin(new)` | admin | Starts handing over the admin role. Nothing changes until the new address accepts |
| `accept_admin()` | proposed admin | Completes the handover. `pending_admin()` shows who it is waiting on |
| `extend_ttl(escrow_id)`, `extend_token(token)` | anyone | Keep storage from expiring. No signature, change only expiry times. `extend_token` never lists an unlisted token |
| `get_escrow`, `get_milestone`, `escrow_count`, `is_token_allowed`, `admin` | anyone | Read-only |

## Events

Every state change emits an event with the escrow id as a topic: `escrow_created`, `escrow_funded`, `milestone_submitted`, `submission_rejected`, `milestone_auto_approved`, `milestone_released`, `milestone_refunded`, `dispute_raised`, `dispute_resolved`, `escrow_completed`, `escrow_cancelled`, `token_allowlist_updated`.

## Errors

| Code | Name | Meaning |
|---|---|---|
| 1 | EscrowNotFound | Unknown escrow id |
| 2 | MilestoneNotFound | Milestone index out of range |
| 3 | TokenNotAllowed | Token is not on the allowlist |
| 4 | InvalidAmount | Non-positive amount, overflow, or payout over the remaining balance |
| 5 | InvalidMilestoneCount | 0 or more than 20 milestones |
| 6 | InvalidParties | Client, freelancer and arbiter are not distinct |
| 7 | InvalidEscrowState | Wrong escrow status for this action |
| 8 | InvalidMilestoneState | Wrong milestone status for this action |
| 9 | Unauthorized | Caller has no role allowing this action |
| 10 | TransferMismatch | Token delivered a different amount than requested |
| 11 | DeadlineNotReached | Refund before the deadline, or the milestone has no deadline |
| 12 | InvalidResolution | Split not allowed for this caller |
| 13 | InvalidDeadline | Deadline is not in the future |
| 14 | InvalidReviewPeriod | Review period is longer than 90 days |
| 15 | AutoApprovalDisabled | The escrow has no review period |
| 16 | ReviewPeriodNotElapsed | The client's review period hasn't ended yet |
| 17 | SubmissionMismatch | The delivery named by the caller is no longer the milestone's current submission |
| 18 | InvalidMilestoneTitle | A milestone title is empty or longer than 128 bytes |
| 19 | NoPendingAdmin | There is no admin handover waiting to be accepted |
| 20 | InactivityPeriodNotElapsed | The freelancer has acted within the last 30 days |
| 21 | DisputeTimeoutNotElapsed | The dispute is younger than 14 days |
| 22 | InvalidApprovers | More than 5 approvers, a repeat, the client, freelancer or arbiter among them, or a threshold outside 1 to `approvers + 1` |
| 23 | AlreadyApproved | This account already approved the milestone's current delivery |

## Accounting invariant

For every escrow, at all times:

```
funded_amount = released_amount + refunded_amount + remaining
remaining ≥ 0
```

The contract's token balance equals the sum of `remaining` across all escrows. `accounting_invariant_random_sequences` in the test suite checks both properties, and also that the total value is conserved, across 200 randomized action sequences.

## Storage

Escrows live in persistent storage, one entry per escrow (milestones are embedded, capped at 20). Each read or write extends the entry's TTL to about 120 days. Inactive escrows past that need a TTL extension (`stellar contract extend`) or a restore.

## Upgradeability

None. The contract has no upgrade entry point, so its rules cannot be changed under existing escrows. A new version means a new deployment.
