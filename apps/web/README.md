# @trevlora/web

The Trevlora web app: a Next.js 16 app that talks directly to the escrow contract through `@trevlora/sdk` and a connected Stellar wallet. It has no backend.

```bash
pnpm --filter @trevlora/sdk build   # once, or after SDK changes
pnpm --filter @trevlora/web dev
```

By default it uses the Testnet contract `CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO`. To point it at your own deployment, set `NEXT_PUBLIC_TREVLORA_CONTRACT_ID` (`./scripts/deploy-testnet.sh` writes it to `.env.testnet`).

| Route | What it does |
|---|---|
| `/` | Landing page, or your dashboard once a wallet is connected (stats, "needs action", disputes) |
| `/escrows/new` | Create an escrow as the client |
| `/escrows/[id]` | Workspace: fund, deliver, approve, request changes, dispute, settle, refund, cancel. Includes on-chain history and document verification. Public, no wallet needed to view |
| `/verify` | Look up any escrow by number |

Get Testnet XLM from [Friendbot](https://lab.stellar.org/account/fund) to try it out.
