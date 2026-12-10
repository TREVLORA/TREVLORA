# State machine

An escrow has its own status, and each milestone has another. They are separate on purpose: an escrow is `Funded` while its milestones move independently.

## Escrow

```mermaid
stateDiagram-v2
    [*] --> Created: create_escrow
    Created --> Funded: fund_escrow (client)
    Created --> Cancelled: cancel_escrow (client or freelancer)
    Funded --> Completed: last milestone settled
    Funded --> Cancelled: cancel_escrow (freelancer)
```

`Completed` and `Cancelled` are final.

## Milestone

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Submitted: submit_milestone (freelancer)
    Submitted --> Submitted: resubmit (restarts review clock)
    Submitted --> Pending: reject_submission (client)
    Submitted --> Released: approve_milestone (client) or co_approve_milestone (approver), once enough approvals are in
    Submitted --> Released: claim_auto_approval (freelancer, after review period)
    Pending --> Refunded: claim_refund (client, deadline passed, nothing ever submitted)
    Pending --> Refunded: claim_inactive_refund (client, freelancer silent for 30 days, nothing ever submitted)
    Pending --> Refunded: cancel_escrow
    Submitted --> Refunded: cancel_escrow
    Pending --> Disputed: raise_dispute (client or freelancer)
    Submitted --> Disputed: raise_dispute (client or freelancer)
    Disputed --> Resolved: resolve_dispute
    Disputed --> Resolved: resolve_expired_dispute (after 14 days, even split)
```

`Released`, `Refunded` and `Resolved` are final. `resolve_dispute` always ends in `Resolved`, whether the client pays in full, the freelancer refunds in full, or the arbiter splits; the `dispute_resolved` event records how much went to each side. `claim_inactive_refund` lets the client take back a `Pending` milestone with no submission once 30 days (`INACTIVITY_PERIOD`) have passed since the freelancer side last acted. That clock restarts at funding, at every `submit_milestone` (on any milestone) and when the client rejects a submission, so a freelancer who is working keeps the escrow safe, and the client cannot reject-then-reclaim at once. It never applies to a `Submitted` or `Disputed` milestone. `resolve_expired_dispute` ends a dispute 14 days (`DISPUTE_TIMEOUT`) after it was raised: the freelancer gets half, rounded down, and the client the rest. The client, freelancer or arbiter can call it. Until someone does, `resolve_dispute` works as before, so an arbiter who is merely late can still decide. A disputed milestone blocks `cancel_escrow` and auto-approval until it is resolved.
