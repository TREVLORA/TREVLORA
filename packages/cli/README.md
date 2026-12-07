# @trevlora/cli

Read-only command line tool for inspecting [Trevlora](https://github.com/TREVLORA/TREVLORA) escrows on Stellar Testnet. It never signs anything and needs no wallet.

```bash
pnpm --filter @trevlora/sdk build
pnpm --filter @trevlora/cli start get 1        # from the repository
```

```
$ trevlora get 1
Escrow #1  Completed
  client      GA3RF…
  funds       total 500, released 500, refunded 0, held 0
  milestones
    0. Website design  100  Released
    ...
```

| Command | What it does |
|---|---|
| `trevlora get <id>` | One escrow: parties, token, funds and milestones |
| `trevlora list [--party G…] [--limit N]` | Escrows, newest first |
| `trevlora events <id>` | On-chain events from the last ~7 days (RPC retention) |
| `trevlora hash <text \| @file>` | SHA-256 used for terms and deliveries, to compare with the on-chain value |

Add `--json` for machine-readable output (bigint values become strings). Point it at another deployment with `--contract C…` or `TREVLORA_CONTRACT_ID`.

Exit codes: `0` success, `1` the lookup failed (for example the escrow does not exist), `2` bad usage.

## Development

```bash
pnpm --filter @trevlora/cli test
pnpm --filter @trevlora/cli build
```
