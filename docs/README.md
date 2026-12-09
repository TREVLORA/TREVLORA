# Trevlora documentation

Start with the section that matches what you want to do.

## Understand the project

| Document | What it covers |
|---|---|
| [FAQ](faq.md) | Short answers about money, cancellation, disputes and privacy |
| [Glossary](glossary.md) | The terms used across the docs and code |
| [Architecture](architecture.md) | Components, trust boundaries and design principles |
| [State machine](state-machine.md) | How escrows and milestones move between states |

## Build on Trevlora

| Document | What it covers |
|---|---|
| [Getting started](getting-started.md) | A sandbox with seeded escrows, then the SDK and document service in ten minutes |
| [Integration guide](integration-guide.md) | Using the SDK in your own app |
| [Contract reference](smart-contracts.md) | Functions, errors, storage and invariants |
| [Events](events.md) | Contract events, their data and their ordering |
| [API reference](api-reference.md) | HTTP endpoints of the document service |

## Run and operate it

| Document | What it covers |
|---|---|
| [Deployment](deployment.md) | Hosting the API and web app, and deploying the contract |
| [Operations](operations.md) | Logs, metrics and a suggested alert list for the document service |
| [Document service](../apps/api/README.md) | Configuration and limitations |

## Security

| Document | What it covers |
|---|---|
| [Security model](security.md) | Trust assumptions, enforced rules and known limitations |
| [Audit readiness](audit-readiness.md) | Where each security property lives in the code and tests |
| [Reviews](reviews/contract-review.md) | Contract, SDK, document service and front-end reviews: [contract](reviews/contract-review.md), [SDK](reviews/sdk-review.md), [API](reviews/api-audit.md), [front end](reviews/frontend-review.md) |
| [Implementation backlog](backlog.md) | The prioritized work the reviews produced |
| [Self-review](self-review.md) | Findings from our own review of the contract (not an audit) |
| [Security policy](../SECURITY.md) | How to report a vulnerability |

## Contribute

See [CONTRIBUTING.md](../CONTRIBUTING.md) for setup, labels, how to claim an issue and what a good pull request contains.
