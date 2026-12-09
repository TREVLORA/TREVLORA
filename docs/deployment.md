# Deployment

Trevlora has three parts, and only two need hosting:

| Part | Where it runs | Notes |
|---|---|---|
| Escrow contract | Stellar (already deployed on Testnet) | Deploy your own with `./scripts/deploy-testnet.sh` |
| Document service (`apps/api`) | Any host that runs a Docker container, plus PostgreSQL | Blueprint for [Render](https://render.com) included |
| Web app (`apps/web`) | [Vercel](https://vercel.com), or anything that runs Next.js | Config and a Dockerfile included |

Deploy the API first, because the web app needs its URL.

## 1. Document service on Render

1. Click **Deploy to Render** in the README (or New → Blueprint, pick this repository). `render.yaml` creates the web service and a PostgreSQL database and wires them together. `TOKEN_SECRET` is generated for you.
2. When it's live, open `https://<your-service>.onrender.com/ready`. It should return `{"ok":true,"database":true,"rpc":true}`. Render uses this address as its health check, so if the Stellar RPC node is unreachable, the service is reported unhealthy. `/health` only says the process is running.
3. Leave `ALLOWED_ORIGINS` empty for now. You'll set it in step 3.

**Other hosts:** build the image from the repository root and run it with `DATABASE_URL` and `TOKEN_SECRET` set.

```bash
docker build -f apps/api/Dockerfile -t trevlora-api .
docker run -p 8787:8787 \
  -e DATABASE_URL=postgres://user:pass@host:5432/trevlora \
  -e TOKEN_SECRET=$(openssl rand -hex 32) \
  -e ALLOWED_ORIGINS=https://your-web-app.example \
  trevlora-api
```

See [`apps/api/README.md`](../apps/api/README.md) for every setting.

## 2. Web app on Vercel

1. Click **Deploy with Vercel** in the README (or Import Project, root directory `apps/web`). `apps/web/vercel.json` already sets the monorepo install and build commands.
2. Set `NEXT_PUBLIC_TREVLORA_API_URL` to the API's `https://` URL from step 1.
3. Optionally set `NEXT_PUBLIC_TREVLORA_CONTRACT_ID` to use your own contract deployment. To use another network set `NEXT_PUBLIC_TREVLORA_NETWORK=mainnet` (and `NEXT_PUBLIC_TREVLORA_RPC_URL` for another provider); the contract id is then required. Set the API's `NETWORK` and `TREVLORA_CONTRACT_ID` to the same values, or its startup check will refuse to run.

## 3. Connect them

On the API service, set `ALLOWED_ORIGINS` to the web app's URL (for example `https://trevlora.vercel.app`, no trailing slash) and redeploy. Without it, browsers block the web app's calls to the API.

## 4. Check it works

1. Open the web app and connect a Stellar wallet set to **Testnet** (fund it at [Friendbot](https://lab.stellar.org/account/fund)).
2. Create an escrow, sign in when asked, and confirm the terms appear with "✓ Matches the fingerprint recorded on-chain".

## Things to know

- **Free tiers.** Free web services often sleep when idle (the first request is slow), and free databases may be limited or expire. Check your host's current terms before relying on them, and use a paid database for anything you care about.
- **Backups.** The document service holds the only copy of the agreement text and delivery links. Back up its database. If it's lost, escrow state and funds are safe on-chain, but parties can't read the text again until it's re-uploaded.
- **Mainnet.** Don't. The contract hasn't been independently audited. See [security.md](security.md).
- **Rate limiting.** The API limits sign-in per IP and uploads per wallet, tunable with `AUTH_RATE_LIMIT`, `UPLOAD_RATE_LIMIT` and `RATE_LIMIT_WINDOW`. Reading documents is limited per wallet and per IP (`READ_RATE_LIMIT`, `READ_IP_RATE_LIMIT`), and the escrow read from the chain is reused for `ESCROW_CACHE_MS` so a flood of reads cannot use up the service's Stellar RPC allowance. The counters are in memory, per process, so for several instances or stricter limits add a gateway too. Behind a proxy, set `TRUST_PROXY=true` so limits apply to the real client IP. The Render blueprint sets it, because Render serves the API behind its own proxy. Without it every caller looks like one address and the sign-in limit is shared by all users. Set it only when a proxy you control sits in front, since the address is read from `X-Forwarded-For`.
- **Host name.** In production the API needs `HOME_DOMAIN` (the host it is served from, for example `api.example.com`). Sign-in challenges are bound to it and wallets show it when asking for a signature. On Render it is filled in from `RENDER_EXTERNAL_HOSTNAME`.

## Running everything with Docker

For a local stack or a single server, `docker compose up --build` from the repository root starts PostgreSQL, the API and the web app. Change `TOKEN_SECRET` in `docker-compose.yml` before exposing it anywhere.

To build the web image alone, pass the public settings as build arguments, because Next.js bakes `NEXT_PUBLIC_*` values into the client bundle:

```bash
docker build -f apps/web/Dockerfile -t trevlora-web \
  --build-arg NEXT_PUBLIC_TREVLORA_API_URL=https://api.example.com .
docker run -p 3000:3000 trevlora-web
```

Remember to add the web app's origin to the API's `ALLOWED_ORIGINS`.
