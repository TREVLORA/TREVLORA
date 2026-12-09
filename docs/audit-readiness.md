# Audit readiness

> **Trevlora has not been independently audited.** Treat it as Testnet software. Do not use it with real funds until an independent security review has been completed and published.

This page does not replace an audit. It tells a reviewer where to look: what the contract protects, which functions matter for each concern, and which tests pin the behavior today. Everything here is checked against the code in `contracts/escrow/src`. If you find it out of date, that is a bug in the docs, so please open an issue.

## Scope

| In scope | Where |
|---|---|
| Escrow contract (Rust, Soroban) | `contracts/escrow/src` |
| Generated bindings must match the contract | `packages/sdk/src/generated.ts`, checked by CI |
| Document service: hashes, access control, sign-in | `apps/api/src` |

Out of scope for the contract review: the web app and the SDK, which hold no keys and cannot move funds on their own, though a malicious front end could still show misleading information.

## What a reviewer should try to break

| Concern | Where to read | Pinned by tests |
|---|---|---|
| **Authorization.** Every state-changing function calls `require_auth` on the caller and then checks the caller's role. Look for any path that skips either. | all `pub fn` in `lib.rs`, from `create_escrow` to `cancel_escrow` | `only_client_can_fund_and_approve_only_freelancer_submits`, `approve_without_client_auth_fails`, `approval_requires_the_clients_authorization`, `only_the_arbiter_can_split_a_dispute`, `cancel_permissions_before_and_after_funding`, `cancel_rules`, `every_state_changing_call_demands_exactly_the_right_signer`, `a_call_signed_by_the_wrong_account_is_rejected_by_the_host` |
| **Token transfers.** All payouts go through one helper, `pay`. Funds should only ever reach the client or the freelancer. Fee-on-transfer tokens are rejected at funding (`TransferMismatch`). | `pay`, `fund_escrow` | `fee_on_transfer_tokens_are_rejected_at_funding`, `a_token_that_moves_nothing_is_rejected`, `contract_balance_matches_remaining_across_escrows` |
| **Exits and timeouts.** The client can take back an undelivered milestone after 30 days of freelancer silence, and a dispute splits evenly after 14 days. Check the clocks (`last_activity`, `disputed_at`), that neither exit can touch delivered or disputed work, and that no one can shorten the period. | `claim_inactive_refund`, `resolve_expired_dispute` | `client_can_take_back_an_undelivered_milestone_after_30_days_of_silence`, `the_inactivity_exit_needs_the_client_and_a_funded_escrow`, `a_submitted_milestone_is_never_taken_back_this_way`, `a_disputed_milestone_is_never_taken_back_this_way`, `freelancer_activity_and_a_rejection_restart_the_30_day_clock`, `an_unresolved_dispute_is_split_evenly_after_14_days`, `the_dispute_timeout_can_be_used_by_each_party_and_the_arbiter_but_not_a_stranger`, `the_dispute_timeout_needs_a_dispute_and_cannot_run_twice`, `an_arbiter_can_still_decide_after_the_timeout_until_someone_splits_it` |
| **Dispute resolution.** A dispute freezes a milestone. The client can only concede in full, the freelancer can only refund in full, and only the arbiter can split. Every dispute ends `Resolved`. | `raise_dispute`, `resolve_dispute` | `dispute_resolution_rules`, `settled_milestones_cannot_be_disputed`, `resolutions_outside_the_milestone_amount_are_rejected_for_everyone`, `disputed_milestone_blocks_normal_settlement`, `disputed_milestone_cannot_be_refunded`, `cancel_is_blocked_while_a_milestone_is_disputed` |
| **Accounting.** For every escrow, `released + refunded + remaining = total`, with nothing negative. | `pay`, `release_milestone` | `assert_invariant`, called after state changes, and the randomized `accounting_invariant_random_sequences` |
| **Review period and auto-approval.** A freelancer can claim only after the period, only for a submitted milestone, and never while it is disputed. | `submit_milestone`, `claim_auto_approval` | `freelancer_can_claim_after_the_review_period`, `auto_approval_needs_an_undisputed_submission`, `resubmitting_restarts_the_review_period` |
| **Storage expiration.** Escrows live in persistent storage. Each read or write extends the TTL by about 120 days (`BUMP_AMOUNT`) once under 30 days remain (`BUMP_THRESHOLD`). An escrow untouched for longer than that needs a manual TTL extension or restore. The contract instance is renewed whenever an escrow is loaded (finding 11). | `storage.rs` | `storage_rent_is_extended_whenever_an_escrow_is_touched`, `using_an_escrow_also_renews_the_contract_instance` |
| **Admin powers.** The admin can edit the token allowlist and hand over the role, and cannot touch funds. Removing a token from the allowlist must not trap existing escrows. | `set_token_allowed`, `propose_admin`, `accept_admin` | `admin_manages_allowlist_only`, `admin_handover_moves_the_allowlist_power`, `admin_handover_needs_a_pending_proposal_and_the_proposed_signature`, `removing_a_token_from_the_allowlist_does_not_trap_existing_escrows` |
| **Arithmetic.** Amounts are `i128`. Additions are checked and release builds keep `overflow-checks = true`. | `create_escrow` | `create_validation`, `the_milestone_limit_is_inclusive`, `review_deadline_overflow_is_an_error_not_a_wrap` |

## Known gaps in testing

- Tests advance the ledger to show escrow and allowlist entries are renewed, but none lets an entry actually expire and checks recovery.
- No formal verification or fuzzing beyond the randomized invariant test.
- Browser end-to-end tests cover create, fund, deliver, approve, a stranger's view and a dispute (`apps/web/e2e`). They do not cover claiming payment after a review period, which takes at least three days live. The contract tests cover that with a controlled clock.

## How to run what exists

```bash
cargo test -p trevlora-escrow
cargo clippy -p trevlora-escrow --all-targets -- -D warnings
```

Reporting a vulnerability: see [SECURITY.md](../SECURITY.md). Please do not file public issues for exploitable bugs.
