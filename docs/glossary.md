# Glossary

**Arbiter**: optional third party chosen at creation who can split a disputed milestone.

**Auto-approval**: the freelancer claiming payment for a submitted milestone after the client's review period passes without a response.

**Client**: the party who funds the escrow and approves work.

**Deadline**: optional per-milestone time. It lets the client reclaim a milestone that was never delivered. It never pays anyone by itself.

**Dispute**: a client or freelancer flagging a milestone that is still open (not yet submitted, or submitted and awaiting review). It freezes the milestone until it is resolved.

**Escrow**: one agreement between a client and a freelancer, holding funds for a list of milestones. One contract hosts many escrows, each with its own numeric id.

**Freelancer**: the party who delivers the work and is paid per milestone.

**Milestone**: one deliverable with its own amount and optional deadline, up to 20 per escrow.

**Review period**: seconds the client has to respond to a submission before auto-approval becomes possible. Set at creation, 0 means off, maximum 90 days.

**SEP-10**: the Stellar standard for proving you control an account. The document service uses it for sign-in.

**Soroban**: Stellar's smart contract platform.

**Submission**: a 32-byte SHA-256 fingerprint of the delivery, recorded on-chain when the freelancer submits a milestone.

**Terms hash**: the SHA-256 fingerprint of the agreement text, recorded on-chain at creation.

**Token allowlist**: the tokens the admin permits for escrows.
