# Contract events

Every state change emits an event whose first topic is the event name (snake case) and whose second topic is the escrow id. Fields in the table are the event data. Use `fetchEscrowEvents` from `@trevlora/sdk` to read them. RPC nodes keep only about 7 days of events, so index them yourself for older history.

| Event | Topics | Data | Emitted by |
|---|---|---|---|
| `escrow_created` | `escrow_id` | `client`, `freelancer`, `token`, `total_amount`, `arbiter` (or none), `review_period` (seconds), `terms_hash` | `create_escrow` |
| `approvers_set` | `escrow_id` | `approvers`, `threshold` | `set_approvers` |
| `approval_recorded` | `escrow_id` | `milestone`, `approver`, `approvals`, `needed` | `approve_milestone`, `co_approve_milestone`, when the threshold is not yet reached |
| `escrow_funded` | `escrow_id` | `amount` | `fund_escrow` |
| `milestone_submitted` | `escrow_id` | `milestone`, `submission` (32-byte hash) | `submit_milestone` |
| `submission_rejected` | `escrow_id` | `milestone` | `reject_submission` |
| `milestone_auto_approved` | `escrow_id` | `milestone` | `claim_auto_approval` |
| `milestone_released` | `escrow_id` | `milestone`, `amount` | `approve_milestone`, `co_approve_milestone` (once the threshold is reached), `claim_auto_approval` |
| `milestone_refunded` | `escrow_id` | `milestone`, `amount` | `claim_refund`, `claim_inactive_refund` |
| `dispute_raised` | `escrow_id` | `milestone`, `raised_by` | `raise_dispute` |
| `dispute_resolved` | `escrow_id` | `milestone`, `resolved_by`, `to_freelancer`, `to_client` | `resolve_dispute`, `resolve_expired_dispute` (then `resolved_by` is the caller, and the split is even) |
| `escrow_completed` | `escrow_id` | none | the call that settles the last open milestone |
| `escrow_cancelled` | `escrow_id` | `refunded` | `cancel_escrow` |
| `token_allowlist_updated` | `token` | `allowed` | `set_token_allowed` |
| `admin_proposed` | `new_admin` | `admin` | `propose_admin` |
| `admin_changed` | `new_admin` | `old_admin` | `accept_admin` |

Escrows created before the `escrow_created` change have only the first four data fields. Admin events have an address, not an escrow id, as their topic, so `fetchEscrowEvents` does not return them.

Amounts are integers in the token's smallest unit (7 decimals for Stellar assets).

## Ordering

Within one transaction the event describing a milestone always comes **before** `escrow_completed`:

- Auto-approval: `milestone_auto_approved`, `milestone_released`, then `escrow_completed` if it was the last milestone.
- Approval, refund or dispute resolution: the milestone event, then `escrow_completed` if it was the last milestone.

Consumers can rely on `escrow_completed` being the final event of its transaction.
