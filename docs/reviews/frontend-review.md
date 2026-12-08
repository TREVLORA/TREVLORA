# Front-end review: every important workflow

**Scope:** `apps/web` (`app/page.tsx`, `app/escrows/new/page.tsx`, `app/escrows/[id]/workspace.tsx`, `app/verify/page.tsx`, `lib/wallet.tsx`, `lib/use-action.ts`, `lib/errors.ts`, `lib/escrow-form.ts`, `lib/config.ts`) read in full. Read-only: the app was not run in a browser for this review, and no accessibility tooling was used. Items marked "verify" need a check on a real Testnet wallet. Backlog items are `B-nn` in [../backlog.md](../backlog.md).

## Workflows walked

| Workflow | Where | Result |
|---|---|---|
| Connect, reconnect, disconnect | `lib/wallet.tsx` | Works. See F-5 and F-8. |
| Create an escrow | `escrows/new/page.tsx` | Good validation and double-submit protection. See F-4, F-6, F-12. |
| Fund | workspace banner | Works. No check that the client can afford it before the wallet opens (the simulation reports it). |
| Deliver a milestone | `MilestoneRow` | Size limit enforced, local copy kept for retry. See F-5. |
| Review: approve, request changes | `MilestoneRow` | Approves exactly the hash on screen, and warns on unread evidence. See F-7. |
| Auto-approval claim | `MilestoneRow` | Clear messaging for both roles. |
| Deadline refund | `MilestoneRow` | Only offered when the contract would allow it. |
| Dispute, concede, arbiter split | `MilestoneRow` | Clear. Arbiter gets one-tap splits and a plain outcome sentence. |
| Cancel | sidebar | See F-9. |
| Read terms and deliveries | `TermsCard`, `Deliveries` | One sign-in banner, hash re-verified in the browser. See F-4. |
| Verify without a wallet | `verify/page.tsx`, workspace | Works. See F-1 and F-2. |
| Dashboard | `app/page.tsx` | See F-10. |

## What is solid

- Approval is bound to what is on screen: `approveMilestone(id, index, m.submission)` sends the hash the client was shown, and a mismatch reloads the page.
- Destructive actions (pay, dispute, cancel, resolve) ask for confirmation, and show the exact outcome first for the arbiter.
- One action runs at a time, and the create form cannot be submitted twice.
- Role-aware UI: each party sees only the buttons the contract would accept.
- Documents are checked against the on-chain hash in the browser, not the service's own flag.

## Findings

| # | Severity | Finding |
|---|---|---|
| F-1 | Medium | Any load failure is shown as "Escrow not found" |
| F-2 | Medium | A failed history read is shown as "No recent events" |
| F-3 | Medium | The page never refreshes on its own |
| F-4 | Medium | Terms exist only in one browser's `localStorage`, with no recovery |
| F-5 | Medium | Private text and the document session outlive disconnect |
| F-6 | Medium | Ambiguous transaction outcomes are reported wrongly and invite duplicates |
| F-7 | Low | Confirmations use `window.confirm` |
| F-8 | Low | Wallet startup can throw, and account or network changes are not handled |
| F-9 | Low | The withdraw confirmation does not say what will be refunded |
| F-10 | Medium | The dashboard and landing page read every escrow on the contract |
| F-11 | Medium | The recipient's ability to receive the token is never checked |
| F-12 | Low | The create form does not warn about a funded escrow with no deadline and no arbiter |
| F-13 | Low | The freelancer is not prompted to review the arbiter before starting work |
| F-14 | Low | No automated accessibility checks |

### F-1. Transient errors look like a missing escrow (medium)
In `workspace.tsx` the loading effect catches every `getEscrow` failure into `error`, and the page then renders the heading "Escrow not found" with the error text below it (lines 94-103). A dropped connection or an RPC rate limit therefore tells someone their escrow does not exist, which is alarming when money is involved. Distinguish `EscrowNotFound` from everything else, show "Couldn't load, try again" with a retry button for the rest. (B-25)

### F-2. History failures hide as an empty history (medium)
`getEvents(...).then(…, () => setEvents([]))` turns an RPC error into "No recent events. Stellar RPC keeps about 7 days of history". The explanation is true for old escrows but wrong for an error. Keep a separate error state with a retry. (B-25)

### F-3. No refresh (medium)
The escrow loads once and then only when the viewer acts. If the other party approves, submits or disputes, the page stays stale until the viewer's next action fails with a stale-state error (which now reloads it). Refetch on window focus and every 30 seconds while the tab is visible, and pause during an action. (B-26)

### F-4. Terms cannot be recovered (medium)
After creating an escrow the terms text is kept in `localStorage` (`termsKey`) and uploaded to the document service. If the upload fails and the browser storage is later cleared, or the client switches device, `TermsCard` says "This browser doesn't have the original text" and the freelancer can never read the terms, even though they match the on-chain hash. Two cheap improvements: offer a "download a copy" right after creation, and let *any* party who holds the exact text upload it. The server already verifies the hash, so allowing the freelancer to upload terms they were given elsewhere adds no trust. (B-27, and the API change B-28)

### F-5. Private data left behind (medium)
`disconnect` removes only the saved wallet id. It does not clear the document-service session in `sessionStorage`, and the terms and delivery texts stay in `localStorage` for good (`termsKey`, `deliveryKey`), including after the upload succeeded. On a shared or borrowed computer the next person sees them. Clear the session on disconnect, delete a local copy once the upload is confirmed, and add a "clear local data" action. (B-29)

### F-6. Wrong error text for ambiguous outcomes (medium)
`lib/errors.ts` classifies by message text: anything containing "reject", "declin", "cancel", "denied" or "refus" becomes "Cancelled in your wallet. Nothing was sent.", and anything containing "timeout" or "timed out" becomes "Couldn't reach the Stellar network". Both can be wrong after the transaction was sent. A network that rejects a transaction, or a confirmation timeout on a transaction that later succeeds, would be presented as harmless, and the person retries. In the create form that makes a second escrow. This depends on the SDK reporting an unknown outcome (S-1 in the [SDK review](sdk-review.md)). Once it does, show "Sent, still confirming" with the explorer link, check the chain before allowing a retry, and stop matching on message text. (B-01)

### F-7. `window.confirm` (low)
Approve, dispute, cancel and arbiter resolution use the browser's native `confirm`. Browsers let people suppress dialogs ("prevent this page from creating more"), and `confirm` then returns `false`, so the button silently does nothing. They are also unstyled, hard to use with a screen reader and awkward on a phone. Replace with an in-app dialog that states the amount and the recipient. (B-30)

### F-8. Wallet lifecycle (low)
The reconnect effect parses the saved wallet with `JSON.parse` outside the promise chain, so a corrupted value throws during render and reaches the error boundary instead of being discarded. There is also no handling of the wallet switching accounts or networks while the page is open: the address in state goes stale, and the next signature fails with a message the person cannot act on. Guard the parse, and subscribe to account changes if the kit offers them (verify), or re-read the address before each signature. (B-31)

### F-9. Cancel confirmation (low)
"Withdraw and refund client" says "Every milestone not yet paid goes back to the client". It does not list which milestones, or that a delivery waiting for review is forfeited. Show the amounts and flag submitted milestones. (B-30)

### F-10. Dashboard cost (medium)
`Dashboard` calls `listEscrows({ party })` and the landing page calls `listEscrows({ limit })`. Both read escrows one by one through RPC (S-2). With a few hundred escrows on the contract, every dashboard load is hundreds of RPC calls and slow, and one bad entry breaks it. This is the main scaling limit of the product. An indexer with a per-party query is the real fix (B-13). Until then, cache the list in the session and refresh incrementally from the highest id seen.

### F-11. Can the recipient be paid? (medium, verify)
A freelancer given as a `G…` address must exist on the network and, for a classic asset such as USDC, hold a trustline, or the payout transfer fails. The create form validates only the address format. The failure would surface late: the client funds, the freelancer delivers, and the client's approval fails, leaving the money locked until the freelancer fixes their account. Check the freelancer's account and trustline when the form is filled in (Horizon or RPC account lookup), warn clearly, and check again before the client approves. Verify the exact failure on Testnet first. (B-32)

### F-12. Funded with no way out (low)
Tied to contract finding C-1: the form should warn when there is neither a deadline on any milestone nor an arbiter, because then an absent freelancer cannot be replaced. (B-07)

### F-13. Arbiter not surfaced to the freelancer (low)
Tied to C-2: the arbiter is shown in the sidebar, but nothing asks the freelancer to look at it before starting. A short "Check the arbiter before you start" note on funded escrows that have one, naming what an arbiter can do, closes the gap without a contract change. (B-09)

### F-14. Accessibility (low)
End-to-end tests cover layout and the journey but not accessibility. Add an automated check (axe via Playwright) to the smoke tests, and review focus handling in the modal dialogs once F-7 is done. (B-33)

## Mobile and feedback

Previous work on tap targets, sideways scrolling and transaction feedback is covered by browser tests that fail on regressions. Nothing in this review contradicts it. The remaining mobile items are F-7 (native dialogs) and the long fingerprint lines, which already wrap.
