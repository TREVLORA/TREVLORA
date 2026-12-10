# FAQ

## Who holds the money?
The escrow contract. Neither Trevlora nor any server can move it. Funds go only to the client or the freelancer, through the rules in the [contract reference](smart-contracts.md).

## What if my freelancer disappears?
If they have done nothing for 30 days (no submission, and you have not sent work back), you can take back any milestone they never delivered with **Reclaim (freelancer silent for 30 days)**. Their delivered milestones are not affected. You can also use a deadline refund if you set deadlines.

## What if a dispute is never resolved?
After 14 days either party, or the arbiter, can split the milestone evenly. Before then, the arbiter can still decide any split, and either party can concede.

## What happens if my client disappears?
If the client set a **review period** when creating the escrow, you can claim payment for a submitted milestone once that period has passed without a response. If they set none, funds stay locked until a dispute is settled, so ask the client for a review period before you start. Only the client sets it, when creating the escrow.

## What if the freelancer never delivers?
Once a milestone's deadline passes with nothing ever submitted, the client can reclaim that milestone. Deadlines never move money by themselves, and a milestone with any submission can't be reclaimed this way.

## Can I change an escrow after it is created?
No. Amounts, parties, deadlines and the review period are fixed at creation. To change the deal, cancel (before funding, either party; after funding, the freelancer) and create a new escrow.

## Who can cancel?
Before funding, the client or the freelancer. After funding, only the freelancer, which refunds every unpaid milestone to the client. A client cannot pull funds back after the freelancer started working.

## What is the arbiter for?
An optional third party who can split a disputed milestone. The client names the arbiter when creating the escrow, and the freelancer doesn't sign at that point, so a freelancer should check who the arbiter is before starting work. Without one, a dispute ends only when one side concedes: the client pays in full, or the freelancer refunds in full.

## Are my documents private?
They are stored by the document service and are readable only by the client, freelancer and arbiter, but by default they are **not end-to-end encrypted**, so the service can read them. The contract holds only SHA-256 hashes. For sensitive work, choose **Encrypt the terms and deliveries end to end** when you create the escrow: then the service only holds encrypted text. See [encryption](encryption.md) for what that does and doesn't cover, including that a lost key can't be recovered.

## Which tokens work?
Tokens on the admin's allowlist. On Testnet that includes native XLM and test USDC. Tokens that take a fee on transfer are rejected, because the escrow could not guarantee the amounts.

## Is it audited?
No. It runs on Testnet only. Read the [security model](security.md) before using real value.

## Can the admin steal funds?
No. The admin can only add or remove tokens from the allowlist (and hand over the role). There is no upgrade path and no function that sends funds anywhere but to the client or the freelancer.

## Is there a fee?
The contract takes none. You pay the normal Stellar network fee for each transaction you sign. The document service is free to use.

## Is it on mainnet?
No. Trevlora runs on Testnet only, and mainnet is blocked on an independent audit. See the [roadmap](../README.md#%EF%B8%8F-roadmap).

## How long do escrows stay available?
The contract extends the lifetime of an escrow's storage by about 120 days every time it is read or written. An escrow nobody touches for longer than that could expire, so check on long-running agreements.

## How do I verify a delivery is the one I approved?
Each submission is a SHA-256 hash recorded on-chain. Hash the delivery text yourself (the CLI has a `hash` command) and compare it with the milestone's on-chain `submission`. The web app also re-hashes the documents it shows you.

## How can I contribute?
Pick an issue labelled `good first issue` and follow [CONTRIBUTING.md](../CONTRIBUTING.md).
