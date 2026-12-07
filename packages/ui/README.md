# @trevlora/ui

React components for apps built on Trevlora escrows. They take the SDK's `EscrowView` / `MilestoneView` types, hold no wallet or network logic, and need no CSS framework.

```bash
pnpm add @trevlora/ui @trevlora/sdk react
```

```tsx
import "@trevlora/ui/styles.css";
import { EscrowStatusBadge, MilestoneList, WalletButton } from "@trevlora/ui";

<WalletButton address={address} connecting={connecting} onConnect={connect} onDisconnect={disconnect} />

<EscrowStatusBadge status={escrow.status} />

<MilestoneList
  escrow={escrow}
  symbol="USDC"
  renderActions={(m) => m.status === "Submitted" && <button onClick={() => approve(m.index)}>Approve</button>}
/>
```

| Export | Purpose |
|---|---|
| `EscrowStatusBadge`, `MilestoneStatusBadge` | Coloured, labelled status pills |
| `Badge` | The pill itself, with a `tone` |
| `WalletButton` | Connect / disconnect control; you supply the handlers |
| `MilestoneList` | Milestones with amount, status and deadline; `renderActions` adds your buttons |
| `shortAddress` | `GABC…WXYZ` formatting |

## Styling

`styles.css` is plain CSS using `tv-` classes and a few custom properties (`--tv-accent`, `--tv-accent-text`, `--tv-border`, `--tv-muted`). Override them on `:root` to match your brand, or pass `className` to any component. The Trevlora web app does exactly this: one line, `--tv-accent: #059669;`, makes the wallet button match its emerald theme.

## Development

```bash
pnpm --filter @trevlora/ui test
pnpm --filter @trevlora/ui build
```
