# Trevlora

**Open-source, non-custodial escrow and milestone payments on Stellar.**

Trevlora holds funds (such as USDC) in a Soroban smart contract and releases them milestone by milestone as work is approved. Neither the client nor the freelancer has to trust the other, and no one, Trevlora included, can take custody of the funds.

> **Status:** MVP, Testnet only. The contract has not been audited. Do not use it with real funds.
>
> **Live on Stellar Testnet:** [`CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO`](https://stellar.expert/explorer/testnet/contract/CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO)

## How it works

1. **Create an agreement.** The client records the freelancer, token, milestones and a hash of the written terms.
2. **Fund the escrow.** The client deposits the full amount into the contract.
3. **Deliver.** The freelancer submits each milestone with a delivery reference (a link or file, stored as a hash).
4. **Approve.** The client approves, and that milestone's payment goes to the freelancer in the same transaction.
5. **Done.** When every milestone is settled, the escrow is `Completed`. Every step is a verifiable Stellar transaction.

Example: a $500 website job split into Design ($100), Frontend ($200) and Final delivery ($200).

## Protection for both sides

| Rule | Protects |
|---|---|
| Funds can only ever go to the escrow's client or freelancer | both |
| The contract admin can manage the token allowlist and nothing else. It cannot move funds | both |
| Only the client funds, approves or sends work back | client |
| Only the freelancer submits delivery | freelancer |
| Once funded, the client cannot cancel alone. Only the freelancer can withdraw from the job | freelancer |
| The client can reclaim a milestone only if its deadline passed **and** nothing was ever submitted | both |
| A disputed milestone is frozen: no approval, refund or cancellation | both |
| A milestone can never be paid twice, and payouts can never exceed the deposit | both |

**Disputes.** Either party can freeze an unsettled milestone. It can then be settled:
- by the **client conceding** (paying the freelancer in full),
- by the **freelancer conceding** (refunding the client in full), or
- by an optional **arbiter** that both parties agreed to when the escrow was created. The arbiter can split the milestone between the two, and can't send funds anywhere else.

See [docs/smart-contracts.md](docs/smart-contracts.md) for the full state machine.

## Repository layout

```
contracts/escrow/      Soroban escrow contract (Rust) + tests
apps/web/              Next.js web app: dashboard, create escrow, workspace, disputes, verification
apps/api/              Document service: stores terms and delivery links, checked against on-chain hashes
packages/sdk/          @trevlora/sdk, the TypeScript SDK (typed bindings generated from the contract)
examples/basic-escrow/ End-to-end Testnet script
scripts/               Build, binding generation, Testnet deployment
docs/                  Architecture, contract reference, security model, integration guide
```

## Quick start

Requirements: Rust (with the `wasm32v1-none` target), [Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+, Node 20+, and pnpm.

```bash
# Contract: test and build
cargo test -p trevlora-escrow
stellar contract build --package trevlora-escrow

# SDK
pnpm install
pnpm --filter @trevlora/sdk build
pnpm --filter @trevlora/sdk test

# Web app (uses the live Testnet contract by default)
pnpm --filter @trevlora/sdk build
pnpm --filter @trevlora/api dev        # http://localhost:8787 (terms and delivery storage)
pnpm --filter @trevlora/web dev        # http://localhost:3000

# Deploy your own contract and run the full escrow lifecycle
./scripts/deploy-testnet.sh
source .env.testnet
TREVLORA_CONTRACT_ID=$TREVLORA_CONTRACT_ID pnpm --filter @trevlora/example-basic-escrow start
```

## Using the SDK

```ts
import { Trevlora, TESTNET, usdcContractId } from "@trevlora/sdk";

const trevlora = new Trevlora({ contractId, publicKey, signTransaction }); // e.g. from Stellar Wallets Kit

const { value: escrowId } = await trevlora.createEscrow({
  freelancer: "G...",
  token: usdcContractId(TESTNET),
  terms: "Full agreement text (only its hash goes on-chain)",
  milestones: [
    { title: "UI Design", amount: "100" },
    { title: "Frontend Development", amount: "250" },
    { title: "Final Delivery", amount: "150", deadline: new Date("2027-03-01") },
  ],
});

await trevlora.fundEscrow(escrowId);
// as the freelancer:
await trevlora.submitMilestone(escrowId, 0, "https://link-to-delivery");
// as the client:
await trevlora.approveMilestone(escrowId, 0);
```

See [docs/integration-guide.md](docs/integration-guide.md).

## Roadmap

- [x] Escrow contract: create, fund, submit, approve/reject, refund, dispute, resolve, cancel
- [x] Authorization and accounting tests, including randomized invariant tests
- [x] TypeScript SDK with generated bindings
- [x] Web app: dashboard, create escrow, project workspace, wallet connect (Stellar Wallets Kit), disputes, public verification, on-chain history
- [x] Live Testnet deployment with an end-to-end example
- [x] Document service for agreement text and delivery links, with wallet sign-in (SEP-10) and on-chain hash checks
- [ ] Event indexer and history API (RPC keeps about 7 days of events)
- [ ] Optional end-to-end encryption for stored documents
- [ ] Reusable React components
- [ ] Review-period auto-approval, multi-party approvals
- [ ] Independent security review before any mainnet deployment

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
