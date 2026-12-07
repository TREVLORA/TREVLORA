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
             │ Stellar RPC                 │◀─────│ Indexer (planned)│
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

**Principles**

- **The contract is the only source of truth for money.** Off-chain components such as the indexer, the database and the UI are caches and conveniences. You can rebuild them from contract events.
- **One contract, many escrows.** A single deployment holds every escrow, so integrators only need one contract address. The contract can be split later if the need shows up.
- **Generated bindings.** `scripts/gen-bindings.sh` regenerates `packages/sdk/src/generated.ts` from the compiled contract spec, so the SDK cannot drift from the contract.
- **Non-custodial.** Wallets sign every transaction. Trevlora servers never hold keys.
- **Documents are verifiable, not trusted.** `apps/api` stores agreement text and delivery links, which are only hashes on-chain. It checks each upload against the on-chain hash, limits reads to the escrow's parties (wallet sign-in via SEP-10), and clients re-hash what they receive. If the service disappears, funds and escrow state are unaffected.
