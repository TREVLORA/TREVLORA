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
| Only the client can upload terms | Role check on-chain data |
| Only the freelancer can upload deliveries | Role check on-chain data |
| Terms must match the escrow's on-chain `terms_hash` | Server recomputes SHA-256 |
| A delivery must match the milestone's current on-chain submission | Server recomputes SHA-256, so submit on-chain first |
| The server can't quietly swap a document | Clients re-hash what they receive and compare it to the chain |

The service never holds keys and can't move funds. If it goes down or is wiped, escrows keep working. Parties just can't read the text until it's re-uploaded (the web app keeps a local copy and offers a retry).

## API

| Method | Path | Who |
|---|---|---|
| GET | `/auth/challenge?account=G...` | anyone. Returns a SEP-10 challenge transaction |
| POST | `/auth/token` `{ transaction }` | the signed challenge. Returns `{ token }` |
| PUT | `/escrows/:id/terms` `{ content }` | client |
| PUT | `/escrows/:id/milestones/:i/delivery` `{ content }` | freelancer |
| GET | `/escrows/:id/documents` | any party |
| GET | `/health` | anyone |

Authenticated routes need `Authorization: Bearer <token>`. Limits: terms 50 KB, deliveries 10 KB. Use [`TrevloraDocs`](../../packages/sdk/src/docs.ts) from `@trevlora/sdk` instead of calling these by hand.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | none (in-memory PGlite) | PostgreSQL connection string. Required in production |
| `SERVER_SECRET` | random per start | Stellar secret key (`S...`) that signs sign-in challenges. Required in production. Needs no funds |
| `TOKEN_SECRET` | random per start | Random string for session tokens. Required in production |
| `HOME_DOMAIN` | `localhost` | The API's host name, bound into sign-in challenges |
| `ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated CORS origins |
| `TREVLORA_CONTRACT_ID` | the Testnet deployment | Documents are scoped to one contract |
| `TOKEN_TTL` | `3600` | Session length in seconds |
| `PORT` | `8787` | |

Production start:

```bash
docker compose up -d db          # PostgreSQL, see ../../docker-compose.yml
export DATABASE_URL=postgres://trevlora:trevlora@localhost:5432/trevlora
stellar keys generate trevlora-api-signer          # unfunded key, only signs sign-in challenges
export SERVER_SECRET=$(stellar keys secret trevlora-api-signer)
export TOKEN_SECRET=$(openssl rand -hex 32)
NODE_ENV=production pnpm --filter @trevlora/api build && pnpm --filter @trevlora/api start
```

## Limitations

- **Not end-to-end encrypted.** Whoever runs the service can read stored documents (they cannot alter them undetected). Don't put secrets in terms or deliveries, share them by link instead.
- **No rate limiting.** Put it behind a proxy or gateway that provides it.
- **Escrow data is read live from Stellar RPC** on every request. Add caching if traffic grows.
