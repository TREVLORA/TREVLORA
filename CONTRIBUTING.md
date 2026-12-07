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
5. Make sure CI passes. Run what your change touches:

| Area | Commands |
|---|---|
| Contract | `cargo fmt --all -- --check`, `cargo clippy -p trevlora-escrow --all-targets -- -D warnings`, `cargo test -p trevlora-escrow` |
| SDK, UI, CLI | `pnpm --filter @trevlora/<pkg> typecheck` and `test` (build the SDK first: `pnpm --filter @trevlora/sdk build`) |
| Web app | `pnpm --filter @trevlora/web lint`, `typecheck`, `test`, `build` |
| Browser tests | `pnpm --filter @trevlora/web exec playwright install chromium` once, then `pnpm --filter @trevlora/web e2e` (no blockchain needed). The wallet-to-payment journey runs on Testnet with `pnpm --filter @trevlora/web e2e:journey` and needs the API running |
| Document service | `pnpm --filter @trevlora/api typecheck` and `test` |
| Docker | `docker compose up --build` starts the whole stack |

## Finding something to work on

Issues labelled [good first issue](https://github.com/TREVLORA/TREVLORA/labels/good%20first%20issue) are scoped with hints, how to test, what is out of scope, and acceptance criteria. Docs fixes and extra tests are always welcome. Please don't open issues or PRs just to add activity.

### Labels

| Label | Meaning |
|---|---|
| `good first issue` | Scoped for a newcomer, with hints and a way to test it |
| `help wanted` | Larger work where we'd love help |
| `difficulty: easy` / `medium` / `hard` | A few hours / a day or two / needs design decisions |
| `contract`, `sdk`, `api`, `web`, `testing`, `security`, `accessibility`, `documentation` | The area it touches. Security problems: use [SECURITY.md](SECURITY.md), not a public issue |
| `needs tests` | The change can't merge without tests |

### Taking an issue

1. Comment that you'd like it, so two people don't do the same work. If there's no reply in a couple of days, go ahead.
2. Ask questions on the issue early, before writing a lot of code.
3. Keep the pull request to what the issue asks. Related ideas belong in a new issue.

### What a good pull request has

- It meets every box in the issue's acceptance criteria, and says how you checked.
- Tests that fail without your change (see the table above for the commands per area).
- Lint, typecheck and tests pass locally. CI runs the same commands.
- For anything visible, a short note or screenshot of before and after.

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
