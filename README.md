<div align="center">

<img src="docs/assets/logo.png" alt="Trevlora logo" width="96">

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

> [!WARNING]
> **Testnet only. The contract has not been independently audited.** Do not use it with real funds. See the [security model](docs/security.md) and the [audit-readiness guide](docs/audit-readiness.md) for what has and has not been reviewed.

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
| ⚖️ **Disputes that can't be abused** | A dispute freezes a milestone. Each side can only settle *against themselves* by conceding, unless the client named an arbiter when creating the escrow, who can then split the amount. The freelancer doesn't sign at creation, so they should check the arbiter before starting. |
| ⏱️ **No surprise refunds** | Deadlines never trigger payouts on their own. A client can reclaim a milestone only if its deadline passed **and** nothing was ever delivered. |
| 🕐 **Protection from silent clients** | A client can set a review period. If they neither respond nor dispute within it, the freelancer can claim payment. |
| 👥 **Multi-party approvals** | The client can name up to 5 extra approvers and require several approvals before a milestone is paid, for example a finance lead as well as a project owner. The rule is set before funding, so the freelancer sees it first and can walk away. |
| 🔍 **Verifiable on-chain** | Every step is a public Stellar transaction. Anyone can look up an escrow with no wallet. |
| 📄 **Private terms and deliveries** | The agreement text and delivery links are stored off-chain, readable only by the parties, and checked against on-chain hashes so they can't be quietly altered. For sensitive work, an opt-in [end-to-end encryption](docs/encryption.md) means the document service only ever holds encrypted text. |
| 🔁 **Clear change requests** | When a client asks for changes, both sides are told. The freelancer sees the request instead of an apparently empty milestone. If a delivery was replaced after review, the client's page reloads to show the new one. |
| 🛡️ **Checked before you sign** | Terms over 50,000 bytes, milestone titles over 128 bytes and deliveries over 10,000 bytes are refused before anything is signed. Invalid fields are scrolled into view, and Create stays busy so it can't make duplicate escrows. |
| 📋 **Dashboard sorted by urgency** | Escrows that need you come first, then disputes. Filter tabs show counts, and the summary tiles filter the list when tapped. |
| 🌗 **Light and dark mode** | A header switch, defaulting to your system setting and remembered between visits. No flash of the wrong theme on load. |
| 📱 **Phone friendly** | 44px touch targets, no sideways scrolling, and one sign-in banner per escrow. Browser tests fail if a phone layout breaks. |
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

| | Client | Freelancer | Arbiter (optional) | Extra approver (optional) | Contract admin |
|---|:---:|:---:|:---:|:---:|:---:|
| Fund the escrow | ✅ | | | | |
| Submit a delivery | | ✅ | | | |
| Approve (pays once the threshold is met) | ✅ | | | ✅ | |
| Request changes | ✅ | | | | |
| Claim payment after the review period | | ✅ | | | |
| Reclaim an undelivered, overdue milestone | ✅ | | | | |
| Raise a dispute | ✅ | ✅ | | | |
| Settle a dispute | pay in full | refund in full | any split | | |
| Cancel before funding | ✅ | ✅ | | | |
| Cancel after funding (refunds unpaid milestones) | | ✅ | | | |
| Edit the token allowlist | | | | | ✅ |
| Move or freeze escrowed funds | ❌ | ❌ | ❌ | ❌ | ❌ |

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
<sub><b>Create.</b> Parties, an optional arbiter and extra approvers, token, terms (optionally encrypted) and milestones with deadlines. The total updates as you type.</sub>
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
<tr>
<td colspan="2" valign="top">
<img src="docs/assets/dark.png" alt="A completed escrow in dark mode">
<sub><b>Dark mode.</b> A live Testnet escrow in the dark theme. The switch in the header follows your system setting by default.</sub>
</td>
</tr>
</table>

## 🔗 Live on Testnet

The escrow contract is deployed on Stellar Testnet:

[`CCBBEKVYOWP3Y2ZG4PKPCNJV2TA25ZXHPAUJBDBOSPQ64XG35WLLYSC6`](https://stellar.expert/explorer/testnet/contract/CCBBEKVYOWP3Y2ZG4PKPCNJV2TA25ZXHPAUJBDBOSPQ64XG35WLLYSC6)

A complete $500 escrow (three milestones, paid in native XLM) run on this contract by `examples/basic-escrow` as escrow #3, every step verifiable:

| Step | Transaction |
|---|---|
| Create escrow | [`e2532d2f…`](https://stellar.expert/explorer/testnet/tx/e2532d2f5202b81fae6887e43c2ebbf5be6d3f1c00fa2ed2bd159bde9ec3082a) |
| Fund 500 | [`32d2e7ad…`](https://stellar.expert/explorer/testnet/tx/32d2e7add948a3bf6e5a78651d8f277e9172bbfc7d8bae3fa61bc79091530b98) |
| Submit design | [`c8661301…`](https://stellar.expert/explorer/testnet/tx/c866130145164de3f4e32758eb4a555f8346009bcaaeab1851ba76c9b20ba0a7) |
| Release 100 | [`979d156c…`](https://stellar.expert/explorer/testnet/tx/979d156cb31949bc3fefaedd343753c507595124f1f7ed66bcb6c442bddfc92a) |
| Release 200 | [`eb1bc98b…`](https://stellar.expert/explorer/testnet/tx/eb1bc98bc936dccbd2a734fc2298ac33bfda29feab880a9218a910b6b4379cee) |
| Release 200 (final) | [`ca240f1a…`](https://stellar.expert/explorer/testnet/tx/ca240f1a4a08a1585a1a77eecc77588f2016e316255f00c723ff519b6016a6b6) |

The run ended with status `Completed`, 500 released and nothing left in the contract.

## 🚀 Quick start

**Requirements:** Node 22+, pnpm. To work on the contract you also need Rust (with the `wasm32v1-none` target) and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+.

```bash
git clone https://github.com/TREVLORA/TREVLORA.git && cd TREVLORA
pnpm install
pnpm --filter @trevlora/sdk build

pnpm --filter @trevlora/api dev    # document service  → http://localhost:8787
pnpm --filter @trevlora/web dev    # web app           → http://localhost:3000
```

Prefer containers? `docker compose up --build` starts PostgreSQL, the document service and the web app together (web on :3000, API on :8787).

Open the app, connect a wallet set to Testnet (get free test XLM from [Friendbot](https://lab.stellar.org/account/fund)), and create an escrow. The app uses the Testnet contract above by default, and the API needs no database setup in development.

<details>
<summary><b>Run the whole flow from a script instead</b></summary>

<br>

This creates two throwaway accounts, then runs create → fund → submit → approve for all three milestones against Testnet:

```bash
TREVLORA_API_URL=http://localhost:8787 \
TREVLORA_CONTRACT_ID=CCBBEKVYOWP3Y2ZG4PKPCNJV2TA25ZXHPAUJBDBOSPQ64XG35WLLYSC6 \
pnpm --filter @trevlora/example-basic-escrow start
```

Leave out `TREVLORA_API_URL` to skip the document service.

Building an integration? `pnpm --filter @trevlora/example-sandbox start` creates funded accounts and seeds escrows in the submitted, disputed and unfunded states. See [Getting started](docs/getting-started.md).
</details>

<details>
<summary><b>Run the test suites</b></summary>

<br>

```bash
pnpm test                                     # SDK, API, CLI, UI and web unit tests
pnpm --filter @trevlora/web e2e               # browser smoke tests (Playwright)
pnpm --filter @trevlora/web e2e:journey       # wallet-to-payment journey on Testnet
```

The API tests boot an in-memory Postgres (PGlite) per file, which can be slow on a cold start, so `apps/api/vitest.config.ts` raises the test and hook timeouts to 30 seconds.

Smoke tests run on every pull request. The Testnet journey runs as its own workflow, so a Testnet outage never blocks a PR.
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

## 🔍 Inspect from the terminal

```bash
pnpm --filter @trevlora/sdk build
pnpm --filter @trevlora/cli start get 1          # one escrow
pnpm --filter @trevlora/cli start list --limit 5 # newest first
pnpm --filter @trevlora/cli start events 3       # on-chain history
pnpm --filter @trevlora/cli start hash "terms text"  # compare with the on-chain fingerprint
```

Read-only, no wallet needed, `--json` for scripts. See [packages/cli](packages/cli).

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
  reviewPeriod: 14 * 24 * 60 * 60, // optional: if the client goes silent for 14 days, the freelancer can claim
  milestones: [
    { title: "UI Design", amount: "100" },
    { title: "Frontend Development", amount: "250" },
    { title: "Final Delivery", amount: "150", deadline: new Date("2027-03-01") },
  ],
});
// Optional, before funding: also require a second approver (the client counts as one approval)
await trevlora.setApprovers(escrowId, ["G…a finance lead"], 2);
await trevlora.fundEscrow(escrowId);

// Freelancer: deliver. Client: approve, which pays the freelancer in the same transaction
await trevlora.submitMilestone(escrowId, 0, "https://link-to-the-work");
await trevlora.approveMilestone(escrowId, 0, reviewedSubmission); // the hash the client reviewed
// with extra approvers, this records the client's approval; each approver then calls
// coApproveMilestone(escrowId, 0, reviewedSubmission), and the last one needed pays
// ...or, if the client never responds within the review period:
await trevlora.claimAutoApproval(escrowId, 0, submission);

// Optional encryption: pass encryptDocument(key, "terms", text) as `terms`, and share the key out of band.
// See docs/encryption.md

// Size limits are exported too: MAX_TITLE_BYTES, MAX_TERMS_BYTES, MAX_DELIVERY_BYTES, utf8Length()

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
packages/ui/         @trevlora/ui: React status badges, wallet button, milestone list
packages/cli/        @trevlora/cli: read-only command line inspector
apps/web/            Next.js web app
apps/api/            Document service: stores terms and deliveries, checked against on-chain hashes
examples/            Runnable Testnet scripts: full flow, auto-approval and a developer sandbox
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
- **Tested beyond the happy path.** 62 contract tests cover every function's required signer, wrong-state calls, boundaries and storage rent. Several were checked by deliberately breaking the contract to confirm they fail.
- **Documents are verifiable, not trusted.** The document service rejects any upload whose SHA-256 doesn't match the on-chain hash, and browsers re-hash what they receive.
- **The document service is rate limited.** Sign-in is limited per IP address and uploads per wallet. The limits are in memory, so each API process enforces its own.

A [self-review](docs/self-review.md) of the contract and the document service lists 12 findings, 10 of them fixed and the rest design trade-offs. It is **not** an independent audit. Known limitations, such as client inactivity and the fact that stored documents are not encrypted unless the client opts in, are listed honestly in **[docs/security.md](docs/security.md)**. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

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
| [Getting started](docs/getting-started.md) | A developer sandbox with seeded escrows, then the SDK in ten minutes |
| [Integration guide](docs/integration-guide.md) | Using the SDK in your own app |
| [Document service](apps/api/README.md) | Configuration and limitations |
| [API reference](docs/api-reference.md) | HTTP endpoints, auth and error codes |
| [Events](docs/events.md) | Contract events and their ordering |
| [State machine](docs/state-machine.md) | Escrow and milestone transitions |
| [Encryption](docs/encryption.md) | Optional end-to-end encryption of terms and deliveries |
| [Deployment](docs/deployment.md) | Hosting the API and web app |
| [FAQ](docs/faq.md) and [glossary](docs/glossary.md) | Short answers and the terms we use |
| [Audit readiness](docs/audit-readiness.md) | Where each security property lives in the code and tests |
| [Reviews and backlog](docs/backlog.md) | Function-by-function contract, SDK, API and front-end reviews, and the prioritized work they produced |
| [Self-review](docs/self-review.md) | Our own review of the contract and document service, with findings |
| [Changelog](CHANGELOG.md) | What changed, including breaking contract changes |
| [All documentation](docs/README.md) | The full index |

## 🗺️ Roadmap

- [x] Escrow contract: create, fund, submit, approve or reject, refund, dispute, resolve, cancel
- [x] Authorization tests and randomized accounting-invariant tests
- [x] TypeScript SDK with bindings generated from the contract
- [x] Web app: dashboard, create, workspace, disputes, public verification, on-chain history
- [x] Document service with wallet sign-in and on-chain hash checks
- [x] Testnet deployment and an end-to-end example
- [x] Review period with auto-approval when a client goes silent
- [x] Self-review of the contract and document service, with the findings fixed or documented ([docs/self-review.md](docs/self-review.md))
- [x] Event indexer and history API (RPC keeps about 7 days of events)
- [x] Optional end-to-end encryption for stored documents ([docs/encryption.md](docs/encryption.md))
- [x] Reusable React components (`@trevlora/ui`)
- [x] Read-only CLI, rate limiting and a one-command Docker stack
- [x] Browser end-to-end tests in CI: smoke tests on every PR and a wallet-to-payment Testnet journey ([#6](https://github.com/TREVLORA/TREVLORA/issues/6))
- [x] Multi-party approvals: extra approvers and an approvals threshold, set before funding
- [ ] Independent security audit, required before any mainnet deployment

## 🤝 Contributing

Contributions are welcome, from fixing a typo to extending the contract. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Because the contract handles other people's money, contract changes get extra scrutiny and need tests for the happy path, unauthorized callers and wrong-state calls.

## 📄 License

Released under the [Apache License 2.0](LICENSE). Copyright 2026 The Trevlora Authors, see [NOTICE](NOTICE). Contributions are accepted under the same license.

<div align="center">
<br>
<sub>Built on <a href="https://stellar.org">Stellar</a>. Trevlora is open-source software, not financial or legal advice. Get legal advice before offering escrow commercially.</sub>
</div>
