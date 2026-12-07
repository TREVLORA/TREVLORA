# Changelog

All notable changes to Trevlora. The contract is Testnet-only and unaudited, so interfaces may still change.

## Unreleased

### Added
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

### Changed
- **New Testnet contract** `CCNQ6JQW…S44MUN` (the interface changed). The previous deployments are abandoned.
- `create_escrow` takes a `review_period` argument.

### Fixed
- SDK reported contract errors such as `ReviewPeriodNotElapsed` as `TransactionFailed`; they are now identified by name.

## Earlier work

- Escrow contract with milestones, disputes, refunds and cancellation, and a randomized accounting-invariant test.
- Event order fix: `escrow_completed` is always the last event of its transaction.
- TypeScript SDK with typed bindings, event reader and document client.
- Next.js web app and a document service (Hono, Postgres, SEP-10 sign-in).
- Deployment configuration for Render, Vercel and Docker, CI and project docs.
