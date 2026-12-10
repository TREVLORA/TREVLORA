# Document service API

The service stores agreement text and delivery links off-chain. Everything it stores must hash (SHA-256) to a value already on the contract, so it cannot show different documents than the ones the parties committed to. See [apps/api](../apps/api/README.md) for configuration.

All request and response bodies are JSON. Authenticated routes need `Authorization: Bearer <token>`.

## Sign in (SEP-10)

### `GET /auth/challenge?account=G...`
Returns `{ transaction, network_passphrase }`: a challenge transaction for the wallet to sign. `400` for an invalid account.

### `POST /auth/token`
Body `{ "transaction": "<signed challenge XDR>" }`. Returns `{ token, account, expiresIn }`. `401` if the challenge is unsigned, signed by the wrong key, or expired. `400` if the transaction is missing.

## Documents

Routes take the escrow id from the URL (`400` if it isn't a positive integer) and check your role against the on-chain escrow: `client`, `freelancer`, `arbiter` or one of the escrow's extra approvers. Anyone else gets `403`.

### `PUT /escrows/:id/terms`
Body `{ "content": "..." }`, up to 50,000 bytes. Client, freelancer, arbiter or an extra approver: any party who has the original text can restore it. The SHA-256 of `content` must equal the escrow's on-chain `termsHash`, so nobody can store different text. `403` for anyone who is not a party, `422` on hash mismatch, `413` if too large.

### `PUT /escrows/:id/milestones/:milestone/delivery`
Body `{ "content": "..." }`, up to 10,000 bytes. Freelancer only. Submit on-chain first: the SHA-256 must equal the milestone's current on-chain `submission`, otherwise `422`. `404` for an unknown milestone.

### `GET /escrows/:id/documents`
Returns `{ terms, deliveries }` to the client, freelancer, arbiter or an extra approver. `terms` is `null` if not uploaded (or if the stored text no longer matches the on-chain hash). Each delivery has `milestone`, `hash`, `content`, `createdAt` and `current` (true for the submission under review).

## Example

A complete upload with `curl`. `$API` is the service URL, and `$TOKEN` comes from the sign-in steps above.

```bash
# 1. Ask for a challenge, sign it with the wallet, then exchange it for a token
curl "$API/auth/challenge?account=$G_ADDRESS"
curl -X POST "$API/auth/token" -H "Content-Type: application/json" \
  -d '{"transaction":"<signed challenge XDR>"}'

# 2. Client uploads the agreement text (its SHA-256 must match the on-chain termsHash)
curl -X PUT "$API/escrows/7/terms" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"content":"Design a logo. Three rounds of revisions."}'

# 3. Any party reads what has been stored
curl "$API/escrows/7/documents" -H "Authorization: Bearer $TOKEN"
```

A successful read looks like this:

```json
{
  "terms": "Design a logo. Three rounds of revisions.",
  "deliveries": [
    { "milestone": 0, "hash": "9f2c…", "content": "https://example.com/logo-v1", "createdAt": "2026-01-10T09:30:00.000Z", "current": true }
  ]
}
```

### `DELETE /escrows/:id/documents`
Deletes every document the signed-in wallet uploaded for this escrow (its terms and deliveries) and returns `{ ok: true, deleted: n }`. Other people's documents are untouched. It needs no chain read, so it works when the Stellar node is down. The on-chain fingerprints are not affected, so the same text can be uploaded again. Safe to repeat.

### `POST /auth/logout` and `POST /auth/logout-all`
Need `Authorization: Bearer <token>`. `logout` ends the session the token belongs to, and `logout-all` ends every session of the account (it returns how many it ended). Both are safe to repeat after the first call, which then answers `401` because the session is gone.

Sessions are kept on the server, so a token stops working as soon as its session is ended, not only when it expires. A signed sign-in challenge works once: submitting it a second time to `POST /auth/token` returns `401`.

## Indexed data

The service can follow the contract's events and keep them in its database (see [operations](operations.md#event-indexer)). These two routes need no sign-in, because everything in them is public on-chain data. They return `503` when the indexer is off, and clients should then read the chain directly.

### `GET /indexer/escrows?party=G...&limit=200`
Escrows where the account is client, freelancer, arbiter or an extra approver, newest first: `{ indexedLedger, newestIndexedId, escrows: [{ id, client, freelancer, arbiter, approvers, status, updatedAt }] }`. `status` is the status when the indexer last saw an event for that escrow, so read the escrow from the chain for its current state. `indexedLedger` is how far the indexer has read (`null` before its first run). Escrows with an id above `newestIndexedId` may not be listed yet.

### `GET /indexer/escrows/:id/events`
The stored events, oldest first: `{ events: [{ id, type, ledger, at, txHash, data }] }`. In `data`, amounts are decimal strings and hashes are hex.

## Other

### `GET /health`
Returns `{ ok: true, contractId }`. It only says the process is running.

### `GET /ready`
Checks that the database and the Stellar RPC node both answer. Returns `200` with `{ ok: true, database: true, rpc: true }`, or `503` with `Retry-After` and the same shape showing which one failed. The answer is reused for 5 seconds. Use this for a load balancer or platform health check, and `/health` to see whether the process is alive.

## Errors and limits

Sign-in and document responses carry `Cache-Control: no-store`, so nothing between the service and the browser may keep them.

Errors are `{ "error": "message" }` with a status code: `400` bad input, `401` not signed in, `403` wrong role, `404` unknown escrow or milestone, `413` content too large, `422` content doesn't match the on-chain hash or contains a NUL (U+0000) character, `429` rate limited (with `Retry-After` seconds), `409` the escrow's on-chain data has been archived and must be restored first, `503` the Stellar RPC node did not answer in time (with `Retry-After`; try again).

Sign-in is limited per IP and uploads per wallet. See the [service README](../apps/api/README.md) for the settings.
