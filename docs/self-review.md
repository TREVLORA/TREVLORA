# Self-review of the escrow contract

**This is not an independent audit.** It is a line-by-line review of `contracts/escrow/src/lib.rs` by the project's own tooling and maintainers, written so that an external auditor starts from a list of known issues rather than a blank page. It does not replace an audit, and nothing here should be read as a claim that the contract is safe for real funds. See [audit-readiness](audit-readiness.md) for the map of security properties and [security](security.md) for the trust model.

Reviewed: every public function and helper in `lib.rs`, plus `types.rs` and `storage.rs`. No code changed as a result. Each finding is something to decide on before mainnet.

## What held up

- Every state-changing function calls `require_auth` for the right party. Payouts go through one helper (`pay`) that refuses to send more than the escrow still holds, and only ever to the escrow's client or freelancer.
- The accounting identity `funded = released + refunded + remaining` is preserved by every path, and a randomized test checks it.
- Funding measures the contract's real balance change, so fee-on-transfer tokens are rejected.
- Arithmetic on amounts uses `checked_add`, and review-period overflow is an error rather than a wrap.
- Soroban does not allow a contract to be re-entered during a token call, so saving state after `transfer` is safe here.

## Findings

| # | Severity | Finding |
|---|---|---|
| 1 | Medium | Approval is not bound to a specific submission |
| 2 | Medium | A rejected submission permanently blocks the deadline refund |
| 3 | Low | A dispute can freeze a milestone indefinitely without an arbiter |
| 4 | Low | Milestone titles have no length limit |
| 5 | Low | Admin transfer is a single step |
| 6 | Info | Submissions are accepted after the deadline |

### 1. Approval is not bound to a specific submission (medium)
`approve_milestone(escrow_id, milestone)` pays whatever submission is current. `submit_milestone` may replace a submission that is still awaiting review. If the freelancer resubmits between the moment the client reviews a delivery and the moment the approval executes, the client pays for a delivery they never saw. A test (`approval_pays_whatever_submission_is_current`) documents this.
**Suggested fix:** add an `expected_submission: BytesN<32>` argument to `approve_milestone` and `claim_auto_approval`, and fail if it differs from the stored value. This changes the interface, so it needs a redeploy and regenerated bindings.

### 2. A rejected submission permanently blocks the deadline refund (medium)
`claim_refund` requires that no submission was ever recorded. Rejection returns the milestone to `Pending` but keeps the old submission, so a freelancer who submits anything and then disappears leaves the client unable to reclaim that milestone. Without an arbiter the client's only way out is to ask the freelancer to cancel. This is intended (`late_submission_blocks_refund` tests it) but it is a real trade-off.
**Suggested fix:** clear `submission` and `submitted_at` on rejection, or allow a refund after a rejection once the deadline has passed.

### 3. A dispute can freeze a milestone indefinitely (low)
Either party may dispute a `Pending` or `Submitted` milestone. Without an arbiter the client can only resolve by paying in full and the freelancer only by refunding in full, so a party who refuses to concede keeps the funds locked, including after a deadline. This is documented, and it hurts both sides equally, but it is a griefing path.
**Mitigation:** the FAQ tells parties to agree on an arbiter. A timeout after which an unresolved dispute can be split or refunded is an option.

### 4. Milestone titles have no length limit (low)
`MilestoneInput.title` is an unbounded `String`, and up to 20 milestones live in one storage entry. A very large title can push the entry toward Soroban's size limits so that later writes, such as a submission, fail. Only the creating client can cause it, but the freelancer would then be affected.
**Suggested fix:** cap the title length (for example 128 bytes) in `create_escrow` and return `InvalidMilestoneTitle`.

### 5. Admin transfer is a single step (low)
`set_admin` takes effect immediately. A typo in the new address permanently loses control of the allowlist. The admin cannot touch escrow funds, so the impact is limited to being unable to list new tokens.
**Suggested fix:** two-step transfer (propose, then accept).

### 6. Submissions are accepted after the deadline (info)
A freelancer who submits after the deadline but before the client calls `claim_refund` blocks the refund. Combined with finding 2, a client should claim a refund promptly after a deadline passes. This is covered by `late_submission_blocks_refund`.

## Not reviewed

- The SDK, document service and web app, beyond what `security.md` already states.
- The Soroban host and the token contracts the escrow calls.
- Storage expiry behaviour under real ledger conditions (see [audit-readiness](audit-readiness.md)).
