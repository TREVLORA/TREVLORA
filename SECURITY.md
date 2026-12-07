# Security Policy

Trevlora handles other people's money. Please report vulnerabilities **privately**.

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/TREVLORA/TREVLORA/security/advisories/new). Do not open a public issue or pull request for a security problem. Please include:

- the affected component (contract, SDK, API, web app) and commit,
- steps or a test case that reproduces the problem,
- the impact (for example, funds can be released without client approval).

## What to expect

| Step | Target |
|---|---|
| Acknowledgement of your report | within 72 hours |
| Initial assessment and severity | within 7 days |
| Fix or mitigation plan | shared with you before it is public |
| Public disclosure | after a fix is available, coordinated with you |

These are targets for a volunteer-run project, not guarantees. We will credit you in the advisory unless you prefer to stay anonymous.

## Scope

The escrow contract in `contracts/escrow` is the highest-priority target. Of particular interest: any way to move funds without the required signature, to pay more than was deposited, to pay a milestone twice, or to lock funds permanently.

Also in scope: the SDK, the document service (`apps/api`) and the web app, for example authentication bypass, reading another escrow's documents, or storing content that doesn't match the on-chain hash.

Out of scope: findings that need a compromised user wallet, denial of service by sending large volumes of traffic, social engineering, and issues in third-party dependencies that are already public (report those upstream).

## Good-faith research

If you act in good faith, stay within this scope, avoid touching other people's data and give us reasonable time to fix a problem before disclosing it, we will not pursue action against you. Please test on Testnet, never on accounts or funds that aren't yours.

## Supported versions

Only the `main` branch is supported. There are no released versions and no mainnet deployment.

## Status

The contract has **not** been audited and is deployed on Testnet only. See [docs/security.md](docs/security.md) for the trust model and known limitations, and [docs/audit-readiness.md](docs/audit-readiness.md) for what an auditor would review.
