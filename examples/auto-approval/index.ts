/**
 * Auto-approval on Stellar Testnet: what happens when a client goes silent.
 *
 *   create (30 s review period) -> fund -> submit -> claim too early (refused)
 *   -> wait -> claim payment without the client
 *
 * Real escrows use days, not seconds. Run after ./scripts/deploy-testnet.sh:
 *   TREVLORA_CONTRACT_ID=C... pnpm --filter @trevlora/example-auto-approval start
 */
import { Asset, Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Trevlora, TrevloraError, TESTNET, autoApprovalAt } from "@trevlora/sdk";

const contractId = process.env.TREVLORA_CONTRACT_ID;
if (!contractId) throw new Error("Set TREVLORA_CONTRACT_ID (see scripts/deploy-testnet.sh)");
const token = process.env.TOKEN ?? Asset.native().contractId(TESTNET.networkPassphrase);
const REVIEW_SECONDS = 30;

async function account(label: string) {
  const kp = Keypair.random();
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot failed for ${label}`);
  const sdk = new Trevlora({ contractId: contractId!, publicKey: kp.publicKey(), ...basicNodeSigner(kp, TESTNET.networkPassphrase) });
  return { kp, sdk };
}

const client = await account("client");
const freelancer = await account("freelancer");

const created = await client.sdk.createEscrow({
  freelancer: freelancer.kp.publicKey(),
  token,
  terms: "One small deliverable, paid automatically if the client goes quiet.",
  reviewPeriod: REVIEW_SECONDS,
  milestones: [{ title: "Deliverable", amount: "50" }],
});
const id = created.value;
console.log(`created escrow #${id} with a ${REVIEW_SECONDS}s review period`);
await client.sdk.fundEscrow(id);
await freelancer.sdk.submitMilestone(id, 0, "https://example.com/deliverable");
console.log("freelancer submitted. The client does nothing.");

const escrow = await freelancer.sdk.getEscrow(id);
const at = autoApprovalAt(escrow, 0)!;
console.log(`payment becomes claimable at ${at.toISOString()}`);

try {
  await freelancer.sdk.claimAutoApproval(id, 0, escrow.milestones[0]!.submission!);
  throw new Error("early claim unexpectedly succeeded");
} catch (e) {
  if (!(e instanceof TrevloraError) || e.code !== "ReviewPeriodNotElapsed") throw e;
  console.log(`early claim refused: ${e.message}`);
}

const waitMs = Math.max(0, at.getTime() - Date.now()) + 8000; // ledger time lags wall clock a little
console.log(`waiting ${Math.ceil(waitMs / 1000)}s...`);
await new Promise((r) => setTimeout(r, waitMs));

const claimed = await freelancer.sdk.claimAutoApproval(id, 0, escrow.milestones[0]!.submission!);
console.log(`claimed without the client: ${claimed.explorerUrl}`);

const final = await freelancer.sdk.getEscrow(id);
console.log(`status=${final.status} released=${final.releasedAmount} remaining=${final.remainingAmount}`);
if (final.status !== "Completed" || final.releasedAmount !== "50") process.exit(1);
