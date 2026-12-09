# @trevlora/api

Document service for Trevlora. The escrow contract stores only SHA-256 hashes of the agreement text and of each delivery. This service stores the text itself so the other party can read it, and it **only accepts a document if its hash matches what is on-chain**.

```bash
pnpm --filter @trevlora/sdk build
pnpm --filter @trevlora/api dev      # http://localhost:8787, in-memory database
```

With no `DATABASE_URL` it runs an in-process Postgres (PGlite) so development needs no setup. Data is lost on restart.

## How it stays honest

| Rule | Enforced by |
|---|---|
| Only the escrow's client, freelancer or arbiter can read its documents | Wallet sign-in (SEP-10), then a check of the account against the escrow read from the chain |
| Only a party (client, freelancer or arbiter) can upload terms | Role check against on-chain data |
| Only the freelancer can upload deliveries | Role check on-chain data |
| Terms must match the escrow's on-chain `terms_hash`, whoever uploads them | Server recomputes SHA-256 |
| A delivery must match the milestone's current on-chain submission | Server recomputes SHA-256, so submit on-chain first |
| The server can't quietly swap a document | Clients re-hash what they receive and compare it to the chain |

The service never holds keys and can't move funds. If it goes down or is wiped, escrows keep working. Parties just can't read the text until it's re-uploaded (the web app keeps a local copy and offers a retry).

## API

| Method | Path | Who |
|---|---|---|
| GET | `/auth/challenge?account=G...` | anyone. Returns a SEP-10 challenge transaction |
| POST | `/auth/token` `{ transaction }` | the signed challenge. Returns `{ token }` |
| PUT | `/escrows/:id/terms` `{ content }` | any party |
| PUT | `/escrows/:id/milestones/:i/delivery` `{ content }` | freelancer |
| DELETE | `/escrows/:id/documents` | the author. Deletes what you uploaded for this escrow |
| GET | `/escrows/:id/documents` | any party |
| GET | `/indexer/escrows?party=G...` | anyone. Escrows the indexer stored for an account, newest first. 503 if the indexer is off |
| GET | `/indexer/escrows/:id/events` | anyone. An escrow's stored history, kept beyond the RPC node's 7 days |
| GET | `/health` | anyone. Liveness: the process is up |
| POST | `/auth/logout`, `/auth/logout-all` | a session. End this session, or all of the account's sessions |
| GET | `/ready` | anyone. Readiness: the database and the RPC node answer, else `503` |

Authenticated routes need `Authorization: Bearer <token>`. Limits: terms 50 KB, deliveries 10 KB. Use [`TrevloraDocs`](../../packages/sdk/src/docs.ts) from `@trevlora/sdk` instead of calling these by hand.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | none (in-memory PGlite) | PostgreSQL connection string. Required in production, at least 32 characters |
| `TOKEN_SECRET` | random per start | Long random string. Signs session tokens, and the sign-in key is derived from it. Required in production |
| `SERVER_SECRET` | derived from `TOKEN_SECRET` | Optional Stellar secret key (`S...`) to use as the sign-in key instead. Needs no funds |
| `HOME_DOMAIN` | `RENDER_EXTERNAL_HOSTNAME`, else `localhost`. Required in production | The API's host name, bound into sign-in challenges |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated CORS origins |
| `NETWORK` | `testnet` | `testnet` or `mainnet`. Sets the passphrase that sign-in challenges are bound to, and the default RPC. An unknown value stops startup |
| `RPC_URL` | the network's public RPC | Another Stellar RPC provider for that network |
| `TREVLORA_CONTRACT_ID` | the Testnet deployment | Documents are scoped to one contract. Required when `NETWORK` is not `testnet`. At startup the service reads the contract and refuses to run if it isn't on that network |
| `DB_POOL_MAX` | `10` | Most PostgreSQL connections held open |
| `DB_CONNECT_TIMEOUT_MS` | `5000` | How long to wait for a free connection |
| `DB_IDLE_TIMEOUT_MS` | `30000` | How long an unused connection is kept |
| `DB_STATEMENT_TIMEOUT_MS` | `10000` | Longest a single query may run |
| `TOKEN_TTL` | `3600` | Session length in seconds |
| `AUTH_RATE_LIMIT` | `30` | Sign-in requests per IP per window (`0` = off) |
| `UPLOAD_RATE_LIMIT` | `20` | Document uploads per wallet per window (`0` = off) |
| `READ_RATE_LIMIT` | `60` | Document reads per wallet per window (`0` = off) |
| `READ_IP_RATE_LIMIT` | `300` | Document reads per IP per window, across wallets (`0` = off) |
| `ESCROW_CACHE_MS` | `5000` | How long an escrow read from the chain is reused when showing documents (`0` = off). Uploads always read fresh |
| `METRICS_TOKEN` | none | Serve `GET /metrics` (Prometheus text) to callers sending this bearer token. Without it the endpoint is not served. See [operations](../../docs/operations.md) |
| `INDEXER_INTERVAL_MS` | `15000` | How often the event indexer reads new contract events (`0` = off, and `/indexer/*` returns 503) |
| `RETENTION_DAYS` | `730` | Stored terms and deliveries are deleted this many days after upload (`0` = keep until the author deletes them). Checked at startup and every 6 hours |
| `RPC_TIMEOUT_MS` | `8000` | How long to wait for the Stellar RPC node before answering `503` with `Retry-After` (`0` = no limit) |
| `RATE_LIMIT_WINDOW` | `60` | Window length in seconds |
| `TRUST_PROXY` | `false` | Read the client IP from `X-Forwarded-For`. Enable only behind a proxy that appends to it, or callers can spoof it. The last entry is the one used |

Limits are kept in memory, so with several instances each enforces its own count. Over the limit, the API answers `429` with a `Retry-After` header.
| `PORT` | `8787` | |

Production start (see also [docs/deployment.md](../../docs/deployment.md), including a one-click Render blueprint):

```bash
docker compose up -d db          # only PostgreSQL; plain `docker compose up` runs the whole stack
export DATABASE_URL=postgres://trevlora:trevlora@localhost:5432/trevlora
export TOKEN_SECRET=$(openssl rand -hex 32)
NODE_ENV=production pnpm --filter @trevlora/api build && pnpm --filter @trevlora/api start
```

## Database migrations

The schema is versioned in [`src/migrations.ts`](src/migrations.ts). When the service starts it applies any migration that hasn't been applied (each one all or nothing, recorded in `schema_migrations`), and it refuses to start if the database holds a migration it doesn't know, which means a newer service has already upgraded it.

```bash
pnpm --filter @trevlora/api migrate --status   # show what is applied and pending, change nothing
pnpm --filter @trevlora/api migrate            # apply what is pending
pnpm --filter @trevlora/api migrate:built      # same, from the built service (production)
```

To change the schema, append a migration with the next number. Never edit one that has shipped. A database made before migrations existed is adopted automatically: the first migrations use `IF NOT EXISTS`, so they leave its tables and documents alone and just record themselves.

## Limitations

- **Not end-to-end encrypted.** Whoever runs the service can read stored documents (they cannot alter them undetected). Don't put secrets in terms or deliveries, share them by link instead.
- **Basic, in-memory rate limiting only.** Sign-in is limited per IP and uploads per wallet (see the `*_RATE_LIMIT` settings above). The counters live in one process's memory, so with several instances, or if you need shared or stricter limits, also use a proxy or gateway. Set `TRUST_PROXY=true` only behind a proxy you control, so the client IP comes from `X-Forwarded-For`.
- **Escrow data is read live from Stellar RPC** on every request. Add caching if traffic grows.
