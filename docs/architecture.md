# Architecture

```
┌──────────────────────────┐     ┌───────────────────────────┐
│ Web app (Next.js)        │     │ Third-party apps          │
│ dashboard · create · ... │     │ marketplaces, agencies    │
└────────────┬─────────────┘     └─────────────┬─────────────┘
             │        @trevlora/sdk            │
             └──────────────┬──────────────────┘
                            │  simulate · sign (wallet) · send
             ┌──────────────▼──────────────┐      ┌──────────────────┐
             │ Stellar RPC                 │◀─────│ Indexer          │
             └──────────────┬──────────────┘events│ history · search │
                            │                     └──────────────────┘
             ┌──────────────▼──────────────┐
             │ trevlora-escrow (Soroban)   │  source of truth for
             │ escrows · milestones · funds│  balances and states
             └──────────────┬──────────────┘
                            │ token transfers
             ┌──────────────▼──────────────┐
             │ Stellar Asset Contract (USDC)│
             └─────────────────────────────┘
```

## Components

| Component | Path | Role | Holds funds or keys? |
|---|---|---|---|
| Escrow contract | `contracts/escrow` | Escrows, milestones, payouts, disputes, auto-approval | Funds, under the contract's rules |
| SDK | `packages/sdk` | Typed contract client, event reader, document client | No |
| UI components | `packages/ui` | React badges, wallet button, milestone list | No |
| CLI | `packages/cli` | Read-only inspector: `get`, `list`, `events`, `hash` | No |
| Web app | `apps/web` | Dashboard, create, review, disputes, public verification | No. The user's wallet signs |
| Document service | `apps/api` | Stores terms and delivery text, checked against on-chain hashes. Rate limited | No keys that touch funds. Its sign-in key only signs login challenges |

The document service sits beside the diagram above: the web app and SDK call it over HTTPS for text, and read everything about money from the contract.

**Principles**

- **The contract is the only source of truth for money.** Off-chain components such as the indexer, the database and the UI are caches and conveniences. You can rebuild them from contract events.
- **One contract, many escrows.** A single deployment holds every escrow, so integrators only need one contract address. The contract can be split later if the need shows up.
- **Generated bindings.** `scripts/gen-bindings.sh` regenerates `packages/sdk/src/generated.ts` from the compiled contract spec, so the SDK cannot drift from the contract.
- **Non-custodial.** Wallets sign every transaction. Trevlora servers never hold keys.
- **Documents are verifiable, not trusted.** `apps/api` stores agreement text and delivery links, which are only hashes on-chain. It checks each upload against the on-chain hash, limits reads to the escrow's parties (wallet sign-in via SEP-10), and clients re-hash what they receive. If the service disappears, funds and escrow state are unaffected.
