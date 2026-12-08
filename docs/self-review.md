# Self-review of the escrow contract

**This is not an independent audit.** It is a line-by-line review of `contracts/escrow/src/lib.rs` by the project's own tooling and maintainers, written so that an external auditor starts from a list of known issues rather than a blank page. It does not replace an audit, and nothing here should be read as a claim that the contract is safe for real funds. See [audit-readiness](audit-readiness.md) for the map of security properties and [security](security.md) for the trust model.

Reviewed: every public function and helper in `lib.rs`, plus `types.rs` and `storage.rs` (findings 1 to 6), then the document service and the web app's document handling (findings 7 to 10). A second pass over the contract's logic and tests added findings 11 and 12. Findings 1, 2, 4, 5, 7 to 10 and 12 are fixed. Findings 3 and 6 are design trade-offs that remain, and finding 11 is open. The contract fixes shipped in a redeployed Testnet contract, so escrows made on the earlier one keep its old behaviour.

## What held up

- Every state-changing function calls `require_auth` for the right party. Payouts go through one helper (`pay`) that refuses to send more than the escrow still holds, and only ever to the escrow's client or freelancer.
- The accounting identity `funded = released + refunded + remaining` is preserved by every path, and a randomized test checks it.
- Funding measures the contract's real balance change, so fee-on-transfer tokens are rejected.
- Arithmetic on amounts uses `checked_add`, and review-period overflow is an error rather than a wrap.
- Soroban does not allow a contract to be re-entered during a token call, so saving state after `transfer` is safe here.

## Findings

| # | Severity | Finding |
|---|---|---|
| 1 | Medium | Approval is not bound to a specific submission (fixed) |
| 2 | Medium | A rejected submission permanently blocks the deadline refund (fixed) |
| 3 | Low | A dispute can freeze a milestone indefinitely without an arbiter |
| 4 | Low | Milestone titles have no length limit (fixed) |
| 5 | Low | Admin transfer is a single step (fixed) |
| 6 | Info | Submissions are accepted after the deadline |
| 7 | High | The web app checked documents against a hash the service supplied (fixed) |
| 8 | Medium | Request bodies were read into memory before the size check (fixed) |
| 9 | Medium | The first `X-Forwarded-For` entry was trusted, so limits could be dodged (fixed) |
| 10 | Low | A mistyped rate-limit setting silently turned the limit off (fixed) |
| 11 | Low | The contract instance's storage rent is only extended by creating escrows and admin calls (open) |
| 12 | Low | The API accepted any non-empty `TOKEN_SECRET` in production (fixed) |

### 1. Approval is not bound to a specific submission (medium, fixed)
`approve_milestone(escrow_id, milestone)` pays whatever submission is current. `submit_milestone` may replace a submission that is still awaiting review. If the freelancer resubmits between the moment the client reviews a delivery and the moment the approval executes, the client pays for a delivery they never saw. **Fix:** `approve_milestone` and `claim_auto_approval` now take `expected_submission` and fail with `SubmissionMismatch` if it differs from the stored value. Tests: `approval_must_name_the_submission_that_was_reviewed`, `auto_approval_must_name_the_current_submission_too`.

### 2. A rejected submission permanently blocks the deadline refund (medium, fixed)
`claim_refund` requires that no submission was ever recorded. Rejection returns the milestone to `Pending` but keeps the old submission, so a freelancer who submits anything and then disappears leaves the client unable to reclaim that milestone. Without an arbiter the client's only way out is to ask the freelancer to cancel. **Fix:** rejection now clears `submission` and `submitted_at`, so a milestone that was never delivered acceptably can be refunded after its deadline. Test: `rejection_clears_the_submission_so_the_deadline_refund_works`.

### 3. A dispute can freeze a milestone indefinitely (low)
Either party may dispute a `Pending` or `Submitted` milestone. Without an arbiter the client can only resolve by paying in full and the freelancer only by refunding in full, so a party who refuses to concede keeps the funds locked, including after a deadline. This is documented, and it hurts both sides equally, but it is a griefing path.
**Mitigation:** the FAQ tells parties to agree on an arbiter. A timeout after which an unresolved dispute can be split or refunded is an option.

### 4. Milestone titles have no length limit (low, fixed)
`MilestoneInput.title` is an unbounded `String`, and up to 20 milestones live in one storage entry. A very large title can push the entry toward Soroban's size limits so that later writes, such as a submission, fail. Only the creating client can cause it, but the freelancer would then be affected.
**Fix:** titles must be 1 to 128 bytes, otherwise `InvalidMilestoneTitle`. Test: `milestone_titles_must_be_present_and_short`.

### 5. Admin transfer is a single step (low, fixed)
`set_admin` takes effect immediately. A typo in the new address permanently loses control of the allowlist. The admin cannot touch escrow funds, so the impact is limited to being unable to list new tokens.
**Fix:** `set_admin` is replaced by `propose_admin` and `accept_admin`. Tests: `admin_handover_moves_the_allowlist_power`, `admin_handover_needs_a_pending_proposal_and_the_proposed_signature`.

### 6. Submissions are accepted after the deadline (info)
A freelancer who submits after the deadline but before the client calls `claim_refund` holds the refund up until the client rejects that submission, which now clears it (finding 2). A client should still claim promptly after a deadline passes. Covered by `late_submission_blocks_refund`.

### 7. Documents were verified against a service-supplied hash (high, fixed)
The web app showed "✓ Matches the fingerprint recorded on-chain" after comparing a document with the `hash` field the document service returned. A dishonest or compromised service could send altered text with a matching hash and still get the tick, which defeats the claim that the service cannot alter documents unnoticed. The check now compares against the hash the page read from the contract (`termsHash`, or the milestone's `submission`), and the current delivery is picked by that hash rather than by the service's `current` flag. Earlier submissions are shown without a verdict, because the chain no longer holds their hash.

### 8. Request bodies were read before being size-checked (medium, fixed)
The 50,000 and 10,000 byte limits were applied after the whole JSON body had been parsed, so a caller could make the service buffer an arbitrarily large body. A 512 KiB cap now applies to every request before it is read.

### 9. Rate limits could be dodged with `X-Forwarded-For` (medium, fixed)
With `TRUST_PROXY=true` the service used the first entry, which is whatever the caller sent. A proxy appends the address it saw, so the last entry is the trustworthy one. Callers could previously send a fresh made-up address each time and never hit the limit.

### 10. A mistyped limit setting disabled the limit (low, fixed)
`AUTH_RATE_LIMIT=abc` became `NaN`, and every comparison against `NaN` is false, so no request was ever limited. Numeric settings are now validated at startup and a bad value stops the service. `0` still turns a limit off on purpose.

### 11. The contract instance's storage rent is only extended by creating escrows and admin calls (low, open)
Escrow entries are renewed on every read and write, but the contract instance (the admin, the pending admin and the id counter) is renewed only by `create_escrow`, the constructor and the admin functions. Measured in a test: after half a lifetime of `fund_escrow`, `submit_milestone` and `approve_milestone` calls, the instance had about 1,036,800 ledgers left and none of those calls had renewed it. If nobody creates an escrow or calls an admin function for about 120 days, the instance can expire and every call fails until someone restores it. No funds are lost, because restoring is permissionless, but a long-running escrow could be stuck until then.
**Suggested fix:** call `bump_instance` from `load_escrow`, so any use of the contract renews it. This changes the contract's code, so it needs a redeploy and fresh bindings. It is not applied to the current Testnet contract.

### 12. The API accepted any non-empty `TOKEN_SECRET` in production (low, fixed)
`TOKEN_SECRET` signs session tokens and derives the sign-in key, so a short or guessable value would let someone forge sessions. Production startup now requires at least 32 characters. Test: `refuses a short TOKEN_SECRET in production but not in development`.

## Not reviewed

- The SDK internals, and the web app outside document handling.
- Session tokens cannot be revoked before they expire (default one hour), and a signed sign-in challenge can be redeemed more than once within its five-minute life. Both are normal for stateless SEP-10 sessions.
- The Soroban host and the token contracts the escrow calls.
- Storage expiry under real network conditions. The contract tests now advance the ledger, but only the test environment has been exercised.
