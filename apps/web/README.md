# @trevlora/web

The Trevlora web app: a Next.js 16 app that talks to the escrow contract through `@trevlora/sdk` and a connected Stellar wallet, and to the document service in [`apps/api`](../api) for agreement text and delivery links.

```bash
pnpm --filter @trevlora/sdk build   # once, or after SDK changes
pnpm --filter @trevlora/ui build    # once, or after UI changes
pnpm --filter @trevlora/api dev     # document service on :8787 (separate terminal)
pnpm --filter @trevlora/web dev
```

Set `NEXT_PUBLIC_TREVLORA_API_URL` if the API isn't at `http://localhost:8787`. Without the API the app still works, but the parties can't read each other's terms and deliveries.

By default it uses the Testnet contract `CCNQ6JQWQDAVQBYM6NCZVGB63DKP7EDVWZ5P4RYWMPHWTZH7BUS44MUN`. To point it at your own deployment, set `NEXT_PUBLIC_TREVLORA_CONTRACT_ID` (`./scripts/deploy-testnet.sh` writes it to `.env.testnet`).

| Route | What it does |
|---|---|
| `/` | Landing page, or your dashboard once a wallet is connected (stats, "needs action", disputes) |
| `/escrows/new` | Create an escrow as the client |
| `/escrows/[id]` | Workspace: fund, deliver, approve, request changes, dispute, settle, refund, cancel. Includes on-chain history and document verification. Public, no wallet needed to view |
| `/verify` | Look up any escrow by number |

Get Testnet XLM from [Friendbot](https://lab.stellar.org/account/fund) to try it out.
