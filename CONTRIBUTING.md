# Contributing to Trevlora

Thanks for helping make online payments safer.

## Setup

1. Install Rust (`rustup target add wasm32v1-none`), the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+, Node 20+, and pnpm.
2. Clone the repo and run:

```bash
cargo test -p trevlora-escrow       # contract tests
pnpm install && pnpm -r build       # SDK and packages
pnpm -r test
```

## Workflow

1. Pick an issue, or open one first for anything non-trivial. Comment to claim it.
2. Branch from `main`: `feat/...`, `fix/...`, `docs/...`.
3. Keep PRs focused. Include tests for behavior changes.
4. If you change the contract interface, run `./scripts/gen-bindings.sh` and commit the regenerated `packages/sdk/src/generated.ts`.
5. Make sure CI passes: `cargo fmt --check`, `cargo clippy`, contract tests, SDK typecheck and tests.

## Contract changes

Funds are at stake, so contract PRs get extra scrutiny:

- Every new or changed entry point needs tests for the happy path, unauthorized callers, and wrong-state calls.
- Never add a path that can send funds to anyone other than the escrow's client or freelancer.
- Keep `accounting_invariant_random_sequences` passing, and extend it when you add new actions.
- Update [docs/smart-contracts.md](docs/smart-contracts.md) and [docs/security.md](docs/security.md).

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/): `feat(contract): ...`, `fix(sdk): ...`, `docs: ...`.

## Code of conduct

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
