# Changelog

All notable changes to Trevlora. The contract is Testnet-only and unaudited, so interfaces may still change.

## Unreleased

### Added
- Optional end-to-end encryption for an escrow's terms and deliveries, chosen when the escrow is created. The browser encrypts with AES-256-GCM under a per-escrow key, the fingerprint on-chain is of the encrypted text, and the key travels in a link's `#fragment`, so the document service and the contract need no change. The SDK adds `generateDocumentKey`, `encryptDocument`, `decryptDocument`, `isEncrypted`, `encryptedSize` and `maxPlaintextBytes`. See [docs/encryption.md](docs/encryption.md).
- Multi-party approvals. `set_approvers(escrow_id, approvers, threshold)` (client, before funding) names up to 5 extra approvers and how many approvals a milestone needs, the client counting as one. `approve_milestone` records the client's approval and pays once the threshold is reached, and the new `co_approve_milestone` does the same for an approver. Approvals are cleared when the delivery changes. New events `approvers_set` and `approval_recorded`, new errors `InvalidApprovers` and `AlreadyApproved`, `approvers` and `approval_threshold` on `Escrow`, `approvals` on `Milestone`. The SDK adds `setApprovers`, `coApproveMilestone` and the matching view fields. The document service lets approvers read an escrow's documents, and the indexer stores approvers so each can list their escrows. Auto-approval after the review period is unchanged. Deployed to Testnet at `CCBBEKVYOWP3Y2ZG4PKPCNJV2TA25ZXHPAUJBDBOSPQ64XG35WLLYSC6`. This changes the contract's storage layout, so escrows on earlier contracts, including `CDVAWSRRRQN575G2LVJ6KDWLBAF2SLFWKAOIC2HJD4BZ25TSGA2GZTNL`, are not shown by the app.

### Fixed
- Encrypted escrows couldn't be created in the browser: the browser's `Buffer` polyfill has no `base64url` encoding, so generating the document key threw and nothing happened. The SDK now encodes keys and envelopes with `btoa` and `atob`. Opening a share link with the key while already on that escrow's page now saves the key too, instead of only on a fresh load.

### Changed (breaking, new Testnet contract)
- `approve_milestone` and `claim_auto_approval` take `expected_submission`, and fail with `SubmissionMismatch` if the freelancer replaced the delivery after it was reviewed. SDK: `approveMilestone(id, i, reviewedSubmission)` and `claimAutoApproval(id, i, submission)`.
- Rejecting a submission clears it, so a milestone nobody delivered acceptably can be refunded after its deadline.
- Milestone titles must be 1 to 128 bytes (`InvalidMilestoneTitle`).
- `set_admin` is replaced by `propose_admin` and `accept_admin`.
- Redeployed to Testnet at `CDVAWSRRRQN575G2LVJ6KDWLBAF2SLFWKAOIC2HJD4BZ25TSGA2GZTNL` with: `claim_inactive_refund` (client takes back an undelivered milestone after 30 days of freelancer silence), `resolve_expired_dispute` (even split after 14 days), `extend_ttl` and `extend_token`, admin handover events, and an `escrow_created` event that carries the arbiter, review period and terms hash. `Escrow` gained `last_activity` and `Milestone` gained `disputed_at`, so earlier contracts, including `CB5OLCGZOYE6CPZJN4E5UM2V67LCCK2CIAHL3UZAQXMITBXMEFWORCIF`, are not shown by the app.
- Previous Testnet deployment, same code: `CDCBCV3WNTF24QF35QAKP4DICSY2DB54TVJ2HKZX3IZL36LDAOV5ZCFN`.
- Earlier Testnet deployment: `CB5OLCGZOYE6CPZJN4E5UM2V67LCCK2CIAHL3UZAQXMITBXMEFWORCIF`, which also renews the contract instance whenever an escrow is loaded ([self-review](docs/self-review.md) finding 11). The interface is unchanged. Escrows on earlier contracts (including `CAWXMWKXKT65CW3QK4Q532OLXVS7MHMN3TNY4AR3CGVOD2KYL6R6O3TX`) keep their old behaviour and are not shown by the app.

### Security
- Web: documents are now verified against the hash read from the contract, not one supplied by the document service.
- API: request bodies are capped before being read, the last `X-Forwarded-For` entry is used behind a trusted proxy, and malformed numeric settings stop startup instead of disabling rate limits.
- API: in production `TOKEN_SECRET` must be at least 32 characters, because it signs session tokens and derives the sign-in key.
- Docs: [self-review](docs/self-review.md) of the contract and document handling (not an audit), with ten findings.

### Improved
- Paying someone who can't receive the token: the create form now warns when the freelancer's account doesn't exist, or has no authorised USDC trustline, and the client's Approve button explains why it is unavailable instead of failing in the wallet after the freelancer has delivered. Checked against the ledger; only XLM and USDC are checked. SDK: `canReceive(account, token)`.
- Web: when a transaction is sent but its result isn't seen, the page now looks it up and says what happened instead of reporting a failure. If the network still has no answer, a notice with a link and "Check again" stays up and blocks new actions until it is resolved, so a timeout can't create a second escrow or a second payment. Errors are no longer classified by their wording after signing, so a network refusal is no longer shown as "Cancelled in your wallet".
- SDK: a failure after signing is no longer always `TransactionFailed`. `UserRejected` (wallet declined, nothing sent), `NetworkRejected` (the network refused it, safe to retry) and `TransactionPending` (sent, outcome unknown, with `txHash`) are now separate, and `waitForTransaction(hash)` looks up what happened. Before, a confirmation timeout looked like a failure, so a retry could create a second escrow.
- Mobile: buttons, inputs, the header controls and the nav are 44px tall on phones, form text is 16px so iOS Safari doesn't zoom on focus, the mobile nav highlights the current page, and the footer no longer touches the screen edges. `@trevlora/ui` buttons are 44px on touch screens. Browser smoke tests now fail if a phone layout scrolls sideways or a control is under 44px.

- Asking for changes: a milestone sent back for changes now says so to both sides ("The client asked for changes to your last delivery…"). Before, it looked identical to a milestone nobody had delivered, so the freelancer got no hint that anything was wrong. If the client approves a delivery the freelancer has just replaced, the page now reloads itself to show the new one, instead of leaving the client to retry the same failing action.
- Creating an escrow: tapping Create with a mistake now scrolls to the first invalid field and focuses it (on a phone the errors used to be left off-screen), and the button stays busy through the whole creation, including the terms upload, so a second tap can no longer create a duplicate escrow. Agreement text over the document service's 50,000 byte limit, and milestone titles over the contract's 128 byte limit, are refused before anything is signed. Before, oversized terms were recorded on-chain and then could never be stored for the other parties. A delivery over 10,000 bytes is refused the same way. SDK: `MAX_TITLE_BYTES`, `MAX_TERMS_BYTES`, `MAX_DELIVERY_BYTES` and `utf8Length`, now the single source for the API too.
- Dashboard: escrows that need you come first, then disputes, then the rest, with finished ones last. The filter tabs show counts and stay on one scrollable row on a phone, and the "Needs your action" and "Open disputes" tiles filter the list when tapped. On a phone the tiles sit two per row, status pills no longer break across lines, and the counterparty address has its own line.
- Fixed: a wallet that isn't funded on Testnet yet saw "Couldn't load escrows" on the dashboard. Reading from the contract no longer needs the connected account, so a new user sees the empty state and a "Create your first escrow" button. SDK: views use a read-only client.
- One sign-in: an escrow page now shows a single banner at the top, "Sign in to read the private documents", for the parties who haven't signed in. The terms and each delivery point to it instead of each asking separately. It never appears for people who aren't in the escrow, and the session is kept across reloads.
- Transaction feedback: while an action runs the page now says what it is waiting for ("Check your wallet and approve the request", then "Confirming on Stellar", with a note if it is slow). Cancelling in a wallet shows "Cancelled in your wallet. Nothing was sent." instead of `[object Object]`, an unreachable network is reported as such instead of "Account not found", and an unfunded Testnet account is told to use Friendbot. SDK: failures from wallets that reject with a plain object keep the wallet's own message.
- Toasts no longer run off the left edge of a phone screen.
- Safer payments: approving a milestone asks for confirmation if the client hasn't opened the delivery, and resolving a dispute asks if the arbiter hasn't read the terms and the delivery. Nobody is blocked, since a party may have the work from elsewhere.
- Disputes: an arbiter now gets one-tap choices (pay the freelancer in full, split in half, refund the client in full) and a plain sentence saying who gets what, and can't submit an amount outside the milestone. Before, it was a bare number box.
- Mobile: a connected wallet's address no longer wraps onto two lines in the header (phones show the logo mark only), dashboard tabs and copy buttons are easier to tap, and Create escrow is full width.

### Added
- Docs: function-by-function [contract review](docs/reviews/contract-review.md), [SDK review](docs/reviews/sdk-review.md), [document service audit](docs/reviews/api-audit.md) and [front-end review](docs/reviews/frontend-review.md), with a prioritized [implementation backlog](docs/backlog.md). Findings only: none of them is fixed yet.
- Developer sandbox: `pnpm --filter @trevlora/example-sandbox start` creates funded Testnet accounts and seeds escrows that are submitted, disputed and unfunded. New [getting started guide](docs/getting-started.md). The document service now describes its endpoints at `GET /`.
- Tests for the CLI formatters, the API's chain reader and the documents table constraints.
- Contract tests for every function's required signer, the 20-milestone limit, disputes on settled milestones, out-of-range resolutions and storage rent.
- Project health files: `NOTICE`, `SUPPORT.md`, a docs index, an expanded code of conduct and a fuller security policy (response targets, scope, safe harbour).
- Docs: worked `curl` example in the API reference, more FAQ answers and glossary terms.
- **Review period and auto-approval.** Clients can set a review period (up to 90 days) when creating an escrow. If they don't approve, reject or dispute a submission within it, the freelancer can call `claim_auto_approval` to be paid.
- `Milestone.submitted_at`, `Escrow.review_period`, the `milestone_auto_approved` event and errors `InvalidReviewPeriod`, `AutoApprovalDisabled`, `ReviewPeriodNotElapsed`.
- SDK: `claimAutoApproval`, `autoApprovalAt`, `canClaimAutoApproval`.
- `@trevlora/ui`: status badges, wallet button and milestone list for React apps.
- Document service: rate limiting (per IP on sign-in, per wallet on uploads).
- Docs: FAQ, glossary, event reference, state diagrams, HTTP API reference.
- Testnet example for auto-approval (`examples/auto-approval`).
- Web: light and dark mode with a header switch (follows the system setting, remembers your choice, no flash on load).
- Web: the Trevlora logo, and a landing page with a scrolling "how it works" timeline, live Testnet escrows, a roles overview and an FAQ. Animations respect `prefers-reduced-motion`.
- `@trevlora/cli` for reading escrows from a terminal.
- Browser end-to-end tests (Playwright): smoke tests on every pull request, and a wallet-to-payment journey on Testnet with a fake wallet, in its own workflow.
- `docs/audit-readiness.md`: where a reviewer should look, and which tests pin each risk area.
- Contributor onboarding: difficulty labels, a richer task template, and how to test and what is out of scope on every open issue.

### Changed
- **New Testnet contract** `CCNQ6JQW…S44MUN` (the interface changed). The previous deployments are abandoned.
- `create_escrow` takes a `review_period` argument.

### Fixed
- Documentation said the API had no rate limiting, although sign-in and uploads are limited. It now describes what exists.
- The `cancel_escrow` docs said the client alone could cancel before funding. The code lets either party cancel before funding and only the freelancer after, and a new test pins every case. No behavior changed.
- SDK reported contract errors such as `ReviewPeriodNotElapsed` as `TransactionFailed`; they are now identified by name.

## Earlier work

- Escrow contract with milestones, disputes, refunds and cancellation, and a randomized accounting-invariant test.
- Event order fix: `escrow_completed` is always the last event of its transaction.
- TypeScript SDK with typed bindings, event reader and document client.
- Next.js web app and a document service (Hono, Postgres, SEP-10 sign-in).
- Deployment configuration for Render, Vercel and Docker, CI and project docs.
