# Document service audit: security, reliability, scalability

**Scope:** `apps/api/src` (`app.ts`, `auth.ts`, `chain.ts`, `config.ts`, `db.ts`, `main.ts`, `ratelimit.ts`) plus `render.yaml` and `docker-compose.yml`. Read-only review of the code as it stands. Nothing was load-tested or run against a hostile client. Items marked "verify" depend on library behaviour that was not exercised. Backlog items are `B-nn` in [../backlog.md](../backlog.md). This continues [self-review.md](../self-review.md) findings 7 to 12.

## What is solid

- **Authorization is checked against the chain, not the request.** Every document route reads the escrow from the contract and derives the caller's role from it, so a role cannot be claimed.
- **Content integrity is enforced server-side.** Terms and deliveries are accepted only if their SHA-256 matches the on-chain hash, and the web app re-checks against the hash it read from the contract itself.
- **Sessions are signed and constant-time compared** (`timingSafeEqual`), expire, and reject malformed tokens.
- **Resource caps:** a 512 KiB body limit applies before reading, content has byte limits, escrow ids and milestone indexes are regex-validated, and every SQL statement is parameterised.
- **Fail-safe configuration:** malformed numeric settings stop startup, and production refuses short or missing secrets.
- Internal errors return a generic 500 and the message is not leaked.

## Findings

| # | Severity | Area | Finding |
|---|---|---|---|
| A-1 | High | Reliability | The PostgreSQL pool has no `error` listener, so a dropped idle connection can crash the process |
| A-2 | High | Security, scalability | Reading documents is not rate limited and costs an RPC call before the role check |
| A-3 | Medium | Reliability | The Render blueprint does not set `TRUST_PROXY`, so all users likely share one rate-limit bucket |
| A-4 | Medium | Reliability | `/health` checks nothing, and RPC calls have no timeout |
| A-5 | Medium | Mainnet readiness | The network is hard-coded to Testnet |
| A-6 | Medium | Security | Sign-in challenges can be replayed within five minutes, and sessions cannot be revoked |
| A-7 | Medium | Compliance | There is no retention, deletion or migration story for stored documents |
| A-8 | Low | Security | `HOME_DOMAIN` is not required in production |
| A-9 | Low | Security | Authenticated responses carry no `Cache-Control: no-store` (verify) |
| A-10 | Low | Reliability | A NUL character in content makes a valid upload fail with a 500 |
| A-11 | Low | Reliability | Shutdown does not drain requests |
| A-12 | Low | Operations | Logging is `console.error` only, with no request ids or metrics |
| A-13 | Low | Scalability | Rate-limit state is per process |

### A-1. Unhandled pool errors (high)
`db.ts` creates `new pg.Pool({ connectionString, max: 10 })` with no `pool.on("error", …)` and no connection or statement timeouts. In `pg`, an error on an idle client (a database restart, a failover, a network drop) is emitted on the pool, and an `error` event with no listener crashes the Node process. On a managed database that restarts during maintenance this takes the whole service down until the platform restarts it. **Fix:** add a listener that logs and lets the pool replace the client, set `connectionTimeoutMillis`, `idleTimeoutMillis` and a `statement_timeout`, and add a test that simulates a client error. (B-15)

### A-2. Unthrottled, amplifying reads (high)
`GET /escrows/:id/documents` uses `guard` only. The upload routes also use `byWallet`, but reads have no limiter. `load()` calls `chain.getEscrow(id)` (a Stellar RPC simulation) *before* checking whether the caller is a party. Sign-in is open to any Stellar account, and creating one is free, so a caller can obtain a valid token (30 sign-ins per minute per IP) and then request arbitrary escrow ids as fast as the server allows. Each request costs the API one upstream RPC call, which can exhaust the API's own RPC rate limit and make real users fail.
**Fix:** rate limit reads per account and per IP, cache `getEscrow` results for a few seconds (keyed by id, with in-flight de-duplication), and bound concurrent upstream calls. (B-16)

### A-3. Proxy handling in the shipped blueprint (medium)
`clientIp` ignores forwarding headers unless `TRUST_PROXY=true`. `render.yaml` does not set it (confirmed by search), and Render serves the API behind its own proxy. Unless the platform exposes the client address on the socket, every request then appears to come from the proxy, and the sign-in limit (30 per minute) becomes a limit shared by all users. Verify on a real deployment, then set `TRUST_PROXY=true` in the blueprint and document the trade-off. (B-17)

### A-4. Health and upstream timeouts (medium)
`/health` always returns `{ ok: true }`, so the platform health check passes while the database is down or the RPC is unreachable. `sdkChainReader` has no timeout, so a stalled RPC holds requests open, and any RPC failure other than "not found" surfaces as a 500 instead of a 503. **Fix:** a `/ready` endpoint that checks `SELECT 1` and an RPC `getHealth`, request timeouts with `AbortSignal`, and 503 with `Retry-After` on upstream failure. (B-18)

### A-5. Network is fixed at Testnet (medium)
`config.ts` sets `networkPassphrase: TESTNET.networkPassphrase` and `chain.ts` defaults to `TESTNET`. Mainnet readiness needs a `NETWORK` setting that selects the passphrase, RPC URL and contract, and startup should refuse a contract id that is not deployed on that network. The web app has the same constant in `lib/config.ts`. (B-19)

### A-6. Replayable challenges, no revocation (medium)
The SEP-10 challenge is stateless: a signed challenge is accepted any number of times until its 300-second window closes, and the resulting tokens are valid for `TOKEN_TTL` (default one hour) with no way to revoke one short of rotating `TOKEN_SECRET`, which logs everyone out. A leaked signed challenge or token therefore works for its whole lifetime. **Fix:** record used challenge ids in the database with an expiry (this also makes it correct across instances), add a session id to the token so a single session can be revoked, and keep the one-hour lifetime. (B-20)

### A-7. Retention, deletion and migrations (medium)
Documents are stored in plaintext forever, with no deletion or export path, so a request to remove a party's data has no implementation. Schema changes are `CREATE TABLE IF NOT EXISTS` at boot, which cannot add a column or run a data change safely, and gives several instances no coordinated upgrade. Before real use: a retention policy, an authenticated delete for a party's own documents (while the hash stays on-chain), and a migration tool with a version table. [security.md](../security.md) already states the content is not end-to-end encrypted. (B-21, B-22)

### A-8. `HOME_DOMAIN` (low)
Outside Render it defaults to `localhost`, and production validation only requires `DATABASE_URL` and `TOKEN_SECRET`. The wallet then shows "localhost" in the sign-in prompt and the domain binding that SEP-10 relies on is meaningless. Require it in production. (B-17)

### A-9. Caching of private responses (low, verify)
`secureHeaders()` does not set `Cache-Control`. Confirm what the document responses carry, and add `Cache-Control: no-store` to every authenticated route so a shared cache or the browser's back-forward cache never keeps a private document. (B-23)

### A-10. NUL characters (low)
JSON allows `\u0000`, but a PostgreSQL `TEXT` column cannot store it. Terms that hash correctly but contain one fail the insert and return a generic 500, and the user cannot tell why. Reject it with a 422 and a clear message, and refuse it in the web form. (B-23)

### A-11. Shutdown (low)
`SIGTERM` closes the database and exits immediately without stopping the HTTP server first, so in-flight requests are cut during a deploy. Call `server.close()`, wait for it with a deadline, then close the pool. (B-15)

### A-12. Observability (low)
Logging is `console.error(e)` for 500s and a startup banner. There are no request ids, no access log, no metrics (latency, 4xx and 5xx rates, rate-limit hits, RPC errors) and no alert-ready signal. This is also a Stage 4 requirement (monitoring and incident response). (B-24)

### A-13. Per-process limits (low)
Already documented: the limiter is in memory, so with N instances the effective limit is N times the setting, and a restart clears it. A shared store (the existing PostgreSQL, or Redis) fixes it when more than one instance is needed. (B-16)

## Scalability summary

- The service is stateless apart from the limiter, so it scales horizontally once A-1, A-2 and A-13 are closed.
- The per-request RPC read is the bottleneck: it is on the critical path of every route and is unbounded (A-2, A-4). A short cache removes most of it.
- Database load is small: one indexed insert or one indexed select per request, and rows grow with on-chain submissions only.
- The pool size (10) is fixed in code. Make it configurable.
