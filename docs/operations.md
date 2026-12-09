# Operating the document service

What to watch, and when to be woken up. The service writes JSON logs and, if you ask it to, serves counters for a monitoring system.

## Logs

Every line on stdout is one JSON object with `time`, `level` (`info`, `warn`, `error`) and `message`. Each request produces one line:

```json
{"time":"2026-12-09T14:04:17.142Z","level":"info","message":"request","requestId":"7d0c…","method":"GET","route":"/escrows/:id/documents","status":200,"ms":41}
```

- **`requestId`** is also returned to the caller as the `X-Request-Id` header (and a caller can send its own, 8 to 64 letters, digits, dots, dashes or underscores). When someone reports a failure, ask for that header and search the logs for it.
- **`route`** is the route pattern, never the raw URL, so escrow numbers, accounts and query strings stay out of the logs. A path that matches nothing is logged as `unmatched`.
- Failures are logged with `level: "error"` and `message: "unhandled error"`, with the same `requestId`, the error text and a stack. The caller only ever sees `Internal error`.

## Metrics

Set `METRICS_TOKEN` and call `GET /metrics` with `Authorization: Bearer <token>`. Without a token the endpoint does not exist. The answer is the Prometheus text format. Counters are per process and reset on restart, so use `rate()` or `increase()`, and add them across instances.

| Metric | Labels | Meaning |
|---|---|---|
| `trevlora_http_requests_total` | `method`, `route`, `status` | Requests handled |
| `trevlora_http_request_duration_seconds` | `route`, `le` | Request time histogram, with `_sum` and `_count` |
| `trevlora_rate_limit_hits_total` | `limiter` | Requests refused with 429: `auth`, `upload`, `read_wallet`, `read_ip` |

Health: `GET /health` says the process is running. `GET /ready` says the database and the Stellar RPC node answer (`503` if not).

## Suggested alerts

| Alert | Condition | Why it matters | First thing to check |
|---|---|---|---|
| Not ready | `/ready` is `503` for 5 minutes | The database or the Stellar RPC node is unreachable, so documents can't be read or stored | The body says which: `database` or `rpc` |
| Server errors | 5xx rate above 1% of requests for 10 minutes | Something is broken in the service | Logs with `level: "error"`, by `requestId` |
| Slow requests | p95 of `trevlora_http_request_duration_seconds` above 2 s for 10 minutes | Slow RPC or database. Requests give up on the RPC after `RPC_TIMEOUT_MS` | `/ready`, RPC provider status |
| Node outages | `status="503"` on the document routes above 5% for 5 minutes | The RPC node is timing out | Provider status, or switch `RPC_URL` |
| Sign-in abuse | `rate_limit_hits_total{limiter="auth"}` sustained above 10 a minute | Someone is hammering sign-in | Whether the limits see real client addresses: `TRUST_PROXY` must match your proxy |
| Read abuse | `rate_limit_hits_total{limiter=~"read.*"}` sustained | Someone is polling documents, which costs RPC calls | The offending wallet or IP in your proxy logs |
| Sign-in failing | `status="401"` on `POST /auth/token` above 20% for 15 minutes | A wallet or clock problem, or replayed challenges | Clock skew on the host, `NETWORK` and `HOME_DOMAIN` |
| Restarts | The process restarts more than 3 times in an hour | Crash loop | The last `unhandled error` or startup error before each restart |
| Retention | No `Retention: removed` line for 30 days while old documents exist | The purge isn't running | `RETENTION_DAYS` and the startup log |

These are starting points. Tune them to your traffic, and review them when the service moves to a real network.

## Keeping contract storage alive

Soroban deletes (archives) storage that is not renewed. Using an escrow renews it for about 120 days, but an escrow nobody touches, the contract instance and the token allowlist can all lapse. `scripts/keeper.sh` renews them with the public `extend_ttl` and `extend_token` calls, which need no party's signature:

```sh
CONTRACT_ID=C... TOKENS="C...usdc C...xlm" ./scripts/keeper.sh <identity> testnet
```

- **Schedule:** at least every 30 days (the renewal threshold is 30 days left, the extension 120). Weekly is comfortable. A scheduled GitHub Actions job or a cron entry on the API host both work.
- **Cost:** one small transaction per escrow. Set `FROM` to the lowest escrow id that is still open to skip old, settled ones.
- **If an escrow fails** it has probably been archived already: restore it first (`restoreEscrow` in the SDK, or `stellar contract restore`), then run the keeper again.
- **Not covered:** the escrowed funds sit in the token contract's own storage, which this contract cannot extend. Active escrows are kept alive by this script, and the token issuer's contract keeps its own entries alive when used.
- Not yet run against a real network: try it on Testnet before relying on it.

## Event indexer

The API follows the contract's events and stores them (`indexed_events`), plus each touched escrow's parties and status (`indexed_escrows`). The dashboard uses it to find a wallet's escrows without reading every escrow ever created, and `GET /indexer/escrows/:id/events` serves history past the RPC node's 7 days.

- **How it works:** every `INDEXER_INTERVAL_MS` (15 s) it reads new events from the saved cursor, stores them, then reads each touched escrow from the chain. The cursor moves only after a page is stored, and events are keyed by their RPC id, so a crash or two instances at once cannot duplicate or skip anything.
- **First run:** it starts at the RPC node's oldest ledger (about 7 days back). Events older than that are not recoverable from RPC, so an existing deployment's older history is missing from the index. Escrows older than that are still found, because the web app falls back to reading the chain whenever the index has not started, fails, or is behind (escrows newer than `newestIndexedId` are always read from the chain).
- **Backfill:** to cover older history, point a first run at an archive source before launch. This is not built yet.
- **If the saved cursor falls out of RPC retention** (the service was down for over a week) the RPC call fails and the log shows `Indexer run failed`. Delete the row in `indexer_state` to restart from the oldest available ledger. Events in between are lost.
- **Watch:** `Indexer run failed` log lines, and `indexer_state.updated_at` falling behind by more than a few minutes.
- **Turn it off** with `INDEXER_INTERVAL_MS=0`. Nothing else depends on it.
