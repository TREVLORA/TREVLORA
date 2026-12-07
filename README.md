<div align="center">

<img src="docs/assets/banner.svg" alt="Trevlora: milestone escrow on Stellar" width="100%">

<br>

[![CI](https://github.com/TREVLORA/TREVLORA/actions/workflows/ci.yml/badge.svg)](https://github.com/TREVLORA/TREVLORA/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-10b981.svg)](LICENSE)
[![Stellar](https://img.shields.io/badge/built%20on-Stellar-0f172a?logo=stellar&logoColor=white)](https://stellar.org)
[![Soroban](https://img.shields.io/badge/smart%20contracts-Soroban-6d28d9)](https://developers.stellar.org/docs/build/smart-contracts)
[![Rust](https://img.shields.io/badge/contract-Rust-b7410e?logo=rust&logoColor=white)](contracts/escrow)
[![TypeScript](https://img.shields.io/badge/SDK-TypeScript-3178c6?logo=typescript&logoColor=white)](packages/sdk)
[![Status: Testnet](https://img.shields.io/badge/status-Testnet%20only-f59e0b)](docs/security.md)

**Open-source, non-custodial escrow and milestone payments.**<br>
Lock funds in a Soroban smart contract. Release them as work is approved.

[Quick start](#-quick-start) ·
[How it works](#-how-it-works) ·
[SDK](#-sdk) ·
[Architecture](#-architecture) ·
[Deploy](#-deploy-your-own) ·
[Docs](#-documentation) ·
[Contributing](CONTRIBUTING.md)

</div>

<br>

> [!WARNING]
> Trevlora is an MVP on **Stellar Testnet**. The contract has **not** been independently audited. Do not use it with real funds.

## Why Trevlora

A client wants to pay only for work that's delivered. A freelancer wants to start work knowing the money exists. Neither trusts the other yet, and a traditional escrow service means giving a third party custody of the funds.

Trevlora replaces that middleman with a smart contract. The client deposits the full amount up front, the contract holds it, and each milestone's payment goes to the freelancer the moment the client approves it. **Nobody, Trevlora included, can take the money anywhere except to the client or the freelancer.**

It is built as reusable infrastructure rather than another marketplace: the contract, a typed SDK and a document service that other apps can integrate, plus a ready-made web app on top.

<div align="center">
<br>
<img src="docs/assets/dashboard.png" alt="Trevlora dashboard showing escrows in different states" width="92%">
<br>
<sub>The dashboard: funds locked, what needs your action, and every escrow's progress.</sub>
<br><br>
</div>

## ✨ Features

| | |
|---|---|
| 🔒 **Non-custodial escrow** | Funds sit in the contract, not with a company. The contract admin can only edit the token allowlist and has no path to funds. |
| 🎯 **Milestone payments** | Up to 20 milestones per escrow, each with its own amount and optional deadline. Approving one pays it instantly. |
| ⚖️ **Disputes that can't be abused** | A dispute freezes a milestone. Each side can only settle *against themselves* by conceding, unless both agreed on an arbiter up front, who can split the amount. |
| ⏱️ **No surprise refunds** | Deadlines never trigger payouts on their own. A client can reclaim a milestone only if its deadline passed **and** nothing was ever delivered. |
| 🕐 **Protection from silent clients** | A client can set a review period. If they neither respond nor dispute within it, the freelancer can claim payment. |
| 🔍 **Verifiable on-chain** | Every step is a public Stellar transaction. Anyone can look up an escrow with no wallet. |
| 📄 **Private terms and deliveries** | The agreement text and delivery links are stored off-chain, readable only by the parties, and checked against on-chain hashes so they can't be quietly altered. |
| 🧰 **Developer SDK** | A typed TypeScript client, generated from the contract so it can't drift. |
| 👛 **Any Stellar wallet** | Freighter, xBull, Lobstr, Albedo and more via Stellar Wallets Kit. |

## 🧭 How it works

Take a $500 website job split into three milestones: design ($100), frontend ($200) and final delivery ($200).

```mermaid
sequenceDiagram
    autonumber
    actor C as Client
    actor F as Freelancer
    participant E as Escrow contract

    C->>E: create_escrow(milestones, hash of the terms)
    C->>E: fund_escrow(): deposits the full $500
    loop for each milestone
        F->>E: submit_milestone(hash of the delivery)
        alt client approves
            C->>E: approve_milestone()
            E-->>F: pays that milestone's amount
        else changes needed
            C->>E: reject_submission()
        else disagreement
            C->>E: raise_dispute() and payment freezes
        end
    end
    E-->>C: escrow Completed, $0 left in the contract
```

Each milestone moves through its own small state machine, separate from the escrow's overall status:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Pending
    Pending --> Submitted: freelancer delivers
    Submitted --> Pending: client requests changes
    Submitted --> Released: client approves
    Pending --> Refunded: deadline passed and nothing delivered
    Pending --> Disputed: either party
    Submitted --> Disputed: either party
    Disputed --> Resolved: a party concedes, or the arbiter splits
    Released --> [*]
    Refunded --> [*]
    Resolved --> [*]
```

### Who can do what

| | Client | Freelancer | Arbiter (optional) | Contract admin |
|---|:---:|:---:|:---:|:---:|
| Fund the escrow | ✅ | | | |
| Submit a delivery | | ✅ | | |
| Approve or request changes | ✅ | | | |
| Claim payment after the review period | | ✅ | | |
| Reclaim an undelivered, overdue milestone | ✅ | | | |
| Raise a dispute | ✅ | ✅ | | |
| Settle a dispute | pay in full | refund in full | any split | |
| Cancel after funding | | ✅ | | |
| Edit the token allowlist | | | | ✅ |
| Move or freeze escrowed funds | ❌ | ❌ | ❌ | ❌ |

The full rules, error codes and trust model live in [docs/smart-contracts.md](docs/smart-contracts.md) and [docs/security.md](docs/security.md).

## 🖥️ The app

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/review.png" alt="Escrow workspace: reviewing a delivery">
<sub><b>Review.</b> The client reads the terms and the delivery, both re-checked in the browser against their on-chain fingerprints, then approves, asks for changes or disputes.</sub>
</td>
<td width="50%" valign="top">
<img src="docs/assets/create.png" alt="Create escrow form">
<sub><b>Create.</b> Parties, an optional arbiter, token, terms and milestones with deadlines. The total updates as you type.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/assets/dispute.png" alt="A disputed milestone with an arbiter">
<sub><b>Disputes.</b> A disputed milestone is frozen. Each role sees only the settlements it is allowed to make.</sub>
</td>
<td width="50%" valign="top">
<img src="docs/assets/landing.png" alt="Landing page">
<sub><b>Landing.</b> Connect a wallet to start, or verify any escrow publicly with no wallet at all.</sub>
</td>
</tr>
</table>

## 🔗 Live on Testnet

The escrow contract is deployed on Stellar Testnet:

[`CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO`](https://stellar.expert/explorer/testnet/contract/CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO)

A complete $500 escrow (three milestones) run on it, every step verifiable:

| Step | Transaction |
|---|---|
| Create escrow | [`97d12d6e…`](https://stellar.expert/explorer/testnet/tx/97d12d6e830e6729b6d3ed22545138c59f65bc7590eae5260a52c38ae97c0b83) |
| Fund 500 | [`c3adf76d…`](https://stellar.expert/explorer/testnet/tx/c3adf76d6c29112e103b238eabac3af4f4593bde4086bb0786f85854a8d6625d) |
| Submit design | [`dc1a3803…`](https://stellar.expert/explorer/testnet/tx/dc1a3803d0f9d951bcca2241bcff7a3c9656acb402d5da565edc161aa76df689) |
| Release 100 | [`531fb59a…`](https://stellar.expert/explorer/testnet/tx/531fb59a69291669ef189b507a5caaeb13202ace6137abc38742f8f356e27f30) |
| Release 200 | [`12ef330f…`](https://stellar.expert/explorer/testnet/tx/12ef330f92acbec3998ad603708245e31be142a2180ca9ed9eda4da791d952fd) |
| Release 200 (final) | [`338c13fc…`](https://stellar.expert/explorer/testnet/tx/338c13fc7785a20eaed5fcd52d9b28c6ec06f1c9a6431ae1409694ee0e86790a) |

## 🚀 Quick start

**Requirements:** Node 20+, pnpm. To work on the contract you also need Rust (with the `wasm32v1-none` target) and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+.

```bash
git clone https://github.com/TREVLORA/TREVLORA.git && cd TREVLORA
pnpm install
pnpm --filter @trevlora/sdk build

pnpm --filter @trevlora/api dev    # document service  → http://localhost:8787
pnpm --filter @trevlora/web dev    # web app           → http://localhost:3000
```

Open the app, connect a wallet set to Testnet (get free test XLM from [Friendbot](https://lab.stellar.org/account/fund)), and create an escrow. The app uses the Testnet contract above by default, and the API needs no database setup in development.

<details>
<summary><b>Run the whole flow from a script instead</b></summary>

<br>

This creates two throwaway accounts, then runs create → fund → submit → approve for all three milestones against Testnet:

```bash
TREVLORA_API_URL=http://localhost:8787 \
TREVLORA_CONTRACT_ID=CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO \
pnpm --filter @trevlora/example-basic-escrow start
```

Leave out `TREVLORA_API_URL` to skip the document service.
</details>

<details>
<summary><b>Build, test and deploy the contract</b></summary>

<br>

```bash
cargo test -p trevlora-escrow                 # unit, authorization and accounting-invariant tests
stellar contract build --package trevlora-escrow
./scripts/deploy-testnet.sh                   # deploys and writes .env.testnet
./scripts/gen-bindings.sh                     # regenerate the SDK bindings after a contract change
```
</details>

## 🧰 SDK

```bash
pnpm add @trevlora/sdk @stellar/stellar-sdk
```

```ts
import { Trevlora, TrevloraDocs, TESTNET, usdcContractId } from "@trevlora/sdk";

// publicKey and signTransaction come from a wallet, e.g. Stellar Wallets Kit
const trevlora = new Trevlora({ contractId, publicKey, signTransaction });

// Client: create and fund an escrow
const { value: escrowId } = await trevlora.createEscrow({
  freelancer: "G…",
  token: usdcContractId(TESTNET),
  terms: "Full agreement text. Only its hash goes on-chain.",
  milestones: [
    { title: "UI Design", amount: "100" },
    { title: "Frontend Development", amount: "250" },
    { title: "Final Delivery", amount: "150", deadline: new Date("2027-03-01") },
  ],
});
await trevlora.fundEscrow(escrowId);

// Freelancer: deliver. Client: approve, which pays the freelancer in the same transaction
await trevlora.submitMilestone(escrowId, 0, "https://link-to-the-work");
await trevlora.approveMilestone(escrowId, 0);

// Anyone: read live state and history
const escrow = await trevlora.getEscrow(escrowId);
const history = await trevlora.getEvents(escrowId);
```

Writes simulate first and throw a typed `TrevloraError` (such as `InvalidMilestoneState`) before your wallet is asked to sign. To let the parties read the actual terms and deliveries, add the document service with `TrevloraDocs`. See the **[integration guide](docs/integration-guide.md)**.

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Apps
        W["Web app<br/>Next.js"]
        X["Your app"]
    end

    SDK["@trevlora/sdk"]
    WAL["Stellar wallet<br/>signs transactions"]
    RPC["Stellar RPC"]
    C[("Escrow contract<br/>Soroban")]
    TK["USDC / XLM<br/>token contract"]
    API["Document service<br/>Hono + PostgreSQL"]

    W --> SDK
    X --> SDK
    SDK -- "sign" --> WAL
    SDK -- "simulate and send" --> RPC
    RPC --> C
    C -- "transfers" --> TK
    SDK -- "terms and delivery text" --> API
    API -- "verifies roles and hashes" --> RPC
```

**The contract is the only source of truth for money.** The document service and the web app are conveniences: if the service disappears, funds and escrow state are untouched, and parties only lose the ability to re-read the stored text. See [docs/architecture.md](docs/architecture.md).

### Repository layout

```
contracts/escrow/    Soroban escrow contract (Rust) and its tests
packages/sdk/        @trevlora/sdk: typed client, generated from the contract spec
apps/web/            Next.js web app
apps/api/            Document service: stores terms and deliveries, checked against on-chain hashes
examples/            End-to-end Testnet script
scripts/             Build, binding generation, Testnet deployment
docs/                Architecture, contract reference, security model, integration guide, deployment
```

### Tech stack

| Layer | Technology |
|---|---|
| Contract | Rust, Soroban SDK |
| Chain | Stellar (Testnet) |
| SDK | TypeScript, `@stellar/stellar-sdk` |
| Web | Next.js, React, Tailwind CSS, Stellar Wallets Kit |
| API | Hono, PostgreSQL, SEP-10 wallet sign-in |
| Tests | Soroban test utilities, Vitest, Playwright for browser checks |
| CI | GitHub Actions: contract (fmt, clippy, tests, WASM build, bindings drift), SDK, API, web |

## 🔐 Security

- **Funds can only ever go to the escrow's client or freelancer.** One internal function does every payout and refuses anything above the escrow's remaining balance.
- **Accounting invariant:** for every escrow, `funded = released + refunded + remaining`, and the contract's balance equals the sum of all `remaining`. A randomized test checks this over hundreds of action sequences.
- **No upgrade path.** Its rules can't be changed under existing escrows.
- **Documents are verifiable, not trusted.** The document service rejects any upload whose SHA-256 doesn't match the on-chain hash, and browsers re-hash what they receive.

Known limitations, such as client inactivity and the fact that stored documents are not end-to-end encrypted, are listed honestly in **[docs/security.md](docs/security.md)**. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## ☁️ Deploy your own

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/TREVLORA/TREVLORA)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FTREVLORA%2FTREVLORA&root-directory=apps%2Fweb&env=NEXT_PUBLIC_TREVLORA_API_URL&envDescription=URL%20of%20your%20Trevlora%20document%20service)

Deploy the API on Render first (it provisions PostgreSQL too), then the web app on Vercel with the API's URL, then point the API's `ALLOWED_ORIGINS` at the web app. Step by step in **[docs/deployment.md](docs/deployment.md)**.

## 📚 Documentation

| | |
|---|---|
| [Architecture](docs/architecture.md) | Components and design principles |
| [Contract reference](docs/smart-contracts.md) | State machine, functions, events, errors, invariants |
| [Security model](docs/security.md) | Trust assumptions, enforced rules, known limitations |
| [Integration guide](docs/integration-guide.md) | Using the SDK in your own app |
| [Document service](apps/api/README.md) | API, configuration and limitations |
| [Deployment](docs/deployment.md) | Hosting the API and web app |

## 🗺️ Roadmap

- [x] Escrow contract: create, fund, submit, approve or reject, refund, dispute, resolve, cancel
- [x] Authorization tests and randomized accounting-invariant tests
- [x] TypeScript SDK with bindings generated from the contract
- [x] Web app: dashboard, create, workspace, disputes, public verification, on-chain history
- [x] Document service with wallet sign-in and on-chain hash checks
- [x] Testnet deployment and an end-to-end example
- [x] Review period with auto-approval when a client goes silent
- [ ] Event indexer and history API (RPC keeps about 7 days of events)
- [ ] Optional end-to-end encryption for stored documents
- [ ] Reusable React components
- [ ] Multi-party approvals
- [ ] Independent security audit, required before any mainnet deployment

## 🤝 Contributing

Contributions are welcome, from fixing a typo to extending the contract. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Because the contract handles other people's money, contract changes get extra scrutiny and need tests for the happy path, unauthorized callers and wrong-state calls.

## 📄 License

Released under the [Apache License 2.0](LICENSE).

<div align="center">
<br>
<sub>Built on <a href="https://stellar.org">Stellar</a>. Trevlora is open-source software, not financial or legal advice. Get legal advice before offering escrow commercially.</sub>
</div>
