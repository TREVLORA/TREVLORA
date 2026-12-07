# Security Policy

Trevlora handles other people's money. Please report vulnerabilities **privately**.

## Reporting

Use [GitHub private vulnerability reporting](../../security/advisories/new). Do not open a public issue. Please include:

- the affected component (contract, SDK, web app) and commit,
- steps or a test case that reproduces the problem,
- the impact (for example, funds can be released without client approval).

We aim to acknowledge reports within 72 hours.

## Scope

The escrow contract in `contracts/escrow` is the highest-priority target. Of particular interest: any way to move funds without the required signature, to pay more than was deposited, to pay a milestone twice, or to lock funds permanently.

## Status

The contract has **not** been audited and is deployed on Testnet only. See [docs/security.md](docs/security.md) for the trust model and known limitations.
