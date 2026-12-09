# @trevlora/web

The Trevlora web app: a Next.js 16 app that talks to the escrow contract through `@trevlora/sdk` and a connected Stellar wallet, and to the document service in [`apps/api`](../api) for agreement text and delivery links.

```bash
pnpm --filter @trevlora/sdk build   # once, or after SDK changes
pnpm --filter @trevlora/ui build    # once, or after UI changes
pnpm --filter @trevlora/api dev     # document service on :8787 (separate terminal)
pnpm --filter @trevlora/web dev
```

Set `NEXT_PUBLIC_TREVLORA_API_URL` if the API isn't at `http://localhost:8787`. Without the API the app still works, but the parties can't read each other's terms and deliveries.

By default it uses the Testnet contract `CDCBCV3WNTF24QF35QAKP4DICSY2DB54TVJ2HKZX3IZL36LDAOV5ZCFN`. To point it at your own deployment, set `NEXT_PUBLIC_TREVLORA_CONTRACT_ID` (`./scripts/deploy-testnet.sh` writes it to `.env.testnet`).

| Route | What it does |
|---|---|
| `/` | Landing page, or your dashboard once a wallet is connected (stats, "needs action", disputes) |
| `/escrows/new` | Create an escrow as the client |
| `/escrows/[id]` | Workspace: fund, deliver, approve, request changes, dispute, settle, refund, cancel. Includes on-chain history and document verification. Public, no wallet needed to view |
| `/verify` | Look up any escrow by number |

Get Testnet XLM from [Friendbot](https://lab.stellar.org/account/fund) to try it out.

## Tests

```bash
pnpm --filter @trevlora/web test       # unit tests (Vitest)
pnpm --filter @trevlora/web e2e        # browser smoke tests (Playwright), no blockchain
pnpm --filter @trevlora/web e2e:journey  # wallet-to-payment journey on Testnet
```

Install the browser once with `pnpm --filter @trevlora/web exec playwright install chromium`. The tests start the API and the web app, or reuse them if they are already running (for example from `pnpm dev`). Run `pnpm build` first when they start the app themselves.

The journey uses a fake wallet (`e2e/fake-wallet.ts`) that appears to the app as a Rabet extension and signs with a keypair generated for each run, funded by Friendbot. Nothing secret is stored. It needs network access and runs only when `E2E_TESTNET=1`, which `e2e:journey` sets. It covers create and fund, delivery, approval and payment, a stranger's view, and a dispute. Claiming payment after a review period is left to the contract tests, since the shortest period is three days.
