# Implementation backlog

Produced from four read-only reviews: the [contract review](reviews/contract-review.md), the [SDK review](reviews/sdk-review.md), the [document service audit](reviews/api-audit.md) and the [front-end review](reviews/frontend-review.md). Each row is sized to become one GitHub issue. The P0 items are implemented (marked below); the rest are not, and none of the findings is an independent audit result.

**Priorities**
- **P0**: could lose or lock a user's money, crash the service, or mislead someone about whether money moved. Do before any real-user testing.
- **P1**: a reliability or usability gap that real use will hit soon.
- **P2**: hardening, mainnet readiness and operations.
- **P3**: polish and developer experience.

**Effort:** S is under a day, M is a few days, L is a week or more.

## Sequencing

1. **P0 first.** They are small except B-01, and B-01 unblocks the honest error messages in the web app.
2. **Contract changes go together.** B-08, B-10 and B-35 change the contract and need a redeploy. Make them in one revision, and do it *before* the independent audit in Stage 4, so the auditor reviews the contract that will ship.
3. **B-13 (indexer) is the scaling fix** for B-02 and the dashboard. It is large, so ship the cheap mitigations in B-02 first.
4. **Mainnet readiness** (B-19 to B-24) can run in parallel with the rest.

## P0

| ID | Area | Title | Effort | From | Done when |
|---|---|---|---|---|---|
| B-01 (done) | SDK, web | Distinguish rejected, failed and pending transactions, and stop duplicate retries | M | S-1, F-6 | The SDK throws distinct errors for a wallet rejection, a network rejection (with the result code) and a submitted-but-unconfirmed transaction (with the hash). Web shows "Sent, still confirming" with the explorer link, checks the chain before it allows a retry, and no longer classifies errors by message text. A test simulates a confirmation timeout and asserts no second `createEscrow` is possible. |
| B-15 (done) | API | Handle PostgreSQL pool errors and drain on shutdown | S | A-1, A-11 | `pool.on("error")` logs and the process stays up in a test that kills a client. Connection, idle and statement timeouts are set. `SIGTERM` closes the HTTP server with a deadline before the pool. |
| B-16 (done) | API | Rate limit and cache document reads | M | A-2, A-13 | `GET /escrows/:id/documents` is limited per account and per IP. `getEscrow` is cached for a few seconds with in-flight de-duplication. A test shows N rapid reads cause one RPC call. Limiter state can be moved to a shared store. |
| B-17 (done) | API, deploy | Set `TRUST_PROXY` in the Render blueprint and require `HOME_DOMAIN` in production | S | A-3, A-8 | `render.yaml` sets it, `loadConfig` refuses production without `HOME_DOMAIN`, and [deployment.md](deployment.md) explains the choice. Verified on a real deployment that two clients get separate limits. Real-deployment check of per-client limits still to do. |
| B-32 (done) | Web | Check that the freelancer can receive the token before funding and before approval | M | F-11 | Verify the exact Testnet failure first. The form warns when the freelancer's account does not exist or lacks a trustline for the chosen token, and the approve button explains it instead of failing in the wallet. Exact Testnet failure not yet verified. |

## P1

| ID | Area | Title | Effort | From | Done when |
|---|---|---|---|---|---|
| B-02 | SDK | Make `listEscrows` survive a bad escrow | S | S-2 | A failing read is skipped and reported (`skipped: id[]`), `limit` stops reading older pages early, and the list is cached by id. |
| B-03 (done) | SDK, web | Handle archived ledger entries | M | S-3 | Verify what the installed stellar-sdk reports. Writes restore automatically (one extra signature, explained in the UI) or throw `EscrowArchived`. A test covers an archived escrow. Not yet tried against a real archived entry on Testnet. |
| B-04 | SDK | Read token decimals from the token contract | S | S-4 | Decimals are fetched and cached per token. A token with unreadable decimals is refused. Tests cover 6 and 7 decimals. |
| B-05 (done) | SDK | Expose timeout, fee and retry options, and time-limit document requests | S | S-7, S-9 | Constructor options for transaction timeout, fee and attempts, RPC retry with backoff on 429, `AbortSignal` timeout in `TrevloraDocs`, and the sign-in network passphrase is compared with the SDK's own. |
| B-07 | Web | Warn when an escrow has no deadline and no arbiter | S | C-1, F-12 | The create form explains that an absent freelancer then cannot be replaced, and suggests a deadline or an arbiter. It does not block. |
| B-09 (done) | Web, docs | Make the arbiter visible to the freelancer, and stop saying "agreed" | S | C-2, F-13 | A funded escrow with an arbiter shows the freelancer a "check the arbiter before you start" note. README and docs no longer say both parties agreed unless that is enforced. |
| B-18 (done) | API | Add `/ready` and upstream timeouts | S | A-4 | `/ready` checks the database and RPC. RPC calls time out and return 503 with `Retry-After`. The Render health check uses `/ready`. |
| B-25 | Web | Separate "not found" from load errors, and show history errors | S | F-1, F-2 | A transient failure shows "Couldn't load, try again" with a retry. A failed history read shows an error, not "No recent events". |
| B-26 | Web | Refresh the escrow page on focus and on a timer | S | F-3 | The page refetches on focus and every 30 s while visible, and pauses during an action. An e2e test covers a change made by the other party. |
| B-27 (done) | Web | Offer a copy of the terms at creation and a backup path | S | F-4 | After creating, the client can download the terms. The terms card explains how to recover. |
| B-28 (done) | API, SDK, web | Allow any party to upload terms that match the on-chain hash | S | F-4 | `PUT /escrows/:id/terms` accepts the freelancer and arbiter as well, still checks the hash, and a test covers each role. [api-reference.md](api-reference.md) is updated. |
| B-29 (done) | Web | Clear private local data | S | F-5 | Disconnect clears the document session, a local copy is removed once its upload is confirmed, and Settings has "clear local data". |

## P2

| ID | Area | Title | Effort | From | Done when |
|---|---|---|---|---|---|
| B-06 (done) | SDK | Validate limits in the SDK before building a transaction | S | S-10 | Title and terms size, milestone count, review period and future deadlines throw typed errors from `createEscrow`. |
| B-08 (done) | Contract | Give a funded client an exit, and time out disputes | L | C-1, C-6 | A reviewed design (for example: the client may refund `Pending` milestones with no submission after an inactivity period, and an unresolved dispute can be split after a timeout). Tests, [smart-contracts.md](smart-contracts.md) and [state-machine.md](state-machine.md) updated, redeployed. | **Not redeployed**: the Escrow and Milestone structs changed, so the SDK, API and web can no longer read the current Testnet contract until `scripts/deploy-testnet.sh` is run and the new id is set. Timeouts chosen: 30 days of freelancer silence, 14 days for disputes, even split (odd unit to the client).
| B-10 (done) | Contract | Complete the event set and tidy arithmetic | M | C-3, C-9 | `propose_admin` and `accept_admin` emit events, `escrow_created` carries arbiter, review period and terms hash, `fund_escrow` uses `checked_sub`. [events.md](events.md), SDK event decoding and the web history labels updated. |
| B-11 (done) | Web | Treat escrows you did not create as untrusted until accepted | M | C-4 | Unfunded escrows that name you as freelancer or arbiter appear under "Invitations", titles are shown as plain text, and there is a way to hide one. |
| B-12 (done) | Contract, ops | Add `extend_ttl` and a keeper script | M | C-5, C-8 | A public `extend_ttl(escrow_id)`, a script that bumps live escrows and the token allowlist, and a documented schedule. | Keeper script not run against a real network.
| B-19 (done) | API, web, SDK | Make the network configurable | M | A-5 | A `NETWORK` setting selects passphrase, RPC and contract in the API and the web app, and startup refuses a mismatched contract. |
| B-20 (done) | API | Single-use challenges and revocable sessions | M | A-6 | Used challenge ids are stored with an expiry, tokens carry a session id, and a session can be revoked. Tests cover replay. |
| B-21 (done) | API | Retention and deletion for stored documents | M | A-7 | A documented retention period, an authenticated delete for a party's own documents, and a test. |
| B-22 (done) | API | Versioned schema migrations | M | A-7 | A migrations table and tool replace boot-time `CREATE IF NOT EXISTS`, with a test that upgrades an old schema. |
| B-23 (done) | API, web | `Cache-Control: no-store` and NUL handling | S | A-9, A-10 | Authenticated routes send `no-store`. Content with a NUL character returns 422 and the form rejects it. |
| B-24 (done) | API | Structured logs, request ids and metrics | M | A-12 | JSON logs with a request id, counters for status codes, latency and rate-limit hits, and a documented alert list. Feeds Stage 4 monitoring. |
| B-30 (done) | Web | Replace `window.confirm` with an in-app dialog, and itemise the withdraw refund | M | F-7, F-9 | One accessible dialog component states the amount and recipient, works when native dialogs are suppressed, and the withdraw dialog lists refunded and forfeited milestones. |
| B-31 (done) | Web | Harden the wallet lifecycle | S | F-8 | A corrupted saved value is discarded, and an account or network change updates the page or asks to reconnect. Not yet tried with a real wallet. |
| B-35 (done) | Contract, docs | Document what a token issuer can do to escrowed funds | S | audit question 2 | [security.md](security.md) covers freeze and clawback on USDC, and the contract review records whether any code change is warranted. |

## P3

| ID | Area | Title | Effort | From | Done when |
|---|---|---|---|---|---|
| B-13 (done) | Indexer | Event indexer with a per-party query | L | S-2, F-10 | A service that reads events into a table and answers "escrows for this account", used by the dashboard in place of `listEscrows`. Also serves history beyond the RPC's 7 days. | Not run against a real RPC node; no backfill before the first run.
| B-14 (done) | SDK | Small developer-experience fixes | S | S-5, S-6, S-8 | `id` is also exposed as a string (or documented), hash input is explicit, and every write checks for a connected account first. |
| B-33 (done) | Web | Automated accessibility checks | S | F-14 | An axe check runs in the Playwright smoke tests on the main pages and fails on serious violations. |

## Suggested first issue batch

To get moving without waiting for design decisions: **B-15, B-17, B-25, B-26, B-02, B-07, B-23** are each under a day and independent. Start **B-01** in parallel, since the rest of the error handling depends on it.

## Not in this backlog

The independent audit, mainnet readiness sign-off, incident response and partner recruiting are Stage 4 items in the roadmap. This backlog feeds them: B-08, B-10 and B-35 settle what the auditor will see, and B-19 to B-24 are the engineering half of mainnet readiness.
