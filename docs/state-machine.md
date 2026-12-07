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
    Submitted --> Released: approve_milestone (client)
    Submitted --> Released: claim_auto_approval (freelancer, after review period)
    Pending --> Refunded: claim_refund (client, deadline passed, nothing ever submitted)
    Pending --> Refunded: cancel_escrow
    Submitted --> Refunded: cancel_escrow
    Pending --> Disputed: raise_dispute (client or freelancer)
    Submitted --> Disputed: raise_dispute (client or freelancer)
    Disputed --> Resolved: resolve_dispute
```

`Released`, `Refunded` and `Resolved` are final. `resolve_dispute` always ends in `Resolved`, whether the client pays in full, the freelancer refunds in full, or the arbiter splits; the `dispute_resolved` event records how much went to each side. A disputed milestone blocks `cancel_escrow` and auto-approval until it is resolved.
