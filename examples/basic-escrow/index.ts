/**
 * End-to-end Trevlora escrow on Stellar Testnet, the $500 three-milestone
 * example from the README:
 *
 *   create -> fund -> (submit -> approve) x3 -> completed
 *
 * Run after ./scripts/deploy-testnet.sh:
 *   TREVLORA_CONTRACT_ID=C... pnpm --filter @trevlora/example-basic-escrow start
 *
 * Uses fresh Friendbot-funded accounts and native XLM so it needs no faucet
 * for USDC. Pass TOKEN=<contract id> to use another allowlisted token.
 */
import { Asset, Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Trevlora, TESTNET } from "@trevlora/sdk";

const contractId = process.env.TREVLORA_CONTRACT_ID;
if (!contractId) throw new Error("Set TREVLORA_CONTRACT_ID (see scripts/deploy-testnet.sh)");
const token = process.env.TOKEN ?? Asset.native().contractId(TESTNET.networkPassphrase);

async function fundedAccount(label: string): Promise<Keypair> {
  const kp = Keypair.random();
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot failed for ${label}: ${res.status}`);
  console.log(`${label.padEnd(10)} ${kp.publicKey()}`);
  return kp;
}

function as(kp: Keypair): Trevlora {
  return new Trevlora({
    contractId: contractId!,
    publicKey: kp.publicKey(),
    ...basicNodeSigner(kp, TESTNET.networkPassphrase),
  });
}

const clientKp = await fundedAccount("client");
const freelancerKp = await fundedAccount("freelancer");
const client = as(clientKp);
const freelancer = as(freelancerKp);

const created = await client.createEscrow({
  freelancer: freelancerKp.publicKey(),
  token,
  terms: "Build a marketing website: design, frontend, final delivery.",
  milestones: [
    { title: "Website design", amount: "100" },
    { title: "Frontend development", amount: "200" },
    { title: "Final delivery", amount: "200" },
  ],
});
const id = created.value;
console.log(`\ncreated escrow #${id}  ${created.explorerUrl}`);

const funded = await client.fundEscrow(id);
console.log(`funded 500           ${funded.explorerUrl}`);

const escrow = await client.getEscrow(id);
for (const m of escrow.milestones) {
  const sub = await freelancer.submitMilestone(id, m.index, `https://example.com/delivery/${m.index}`);
  console.log(`submitted #${m.index} ${m.title.padEnd(22)} ${sub.explorerUrl}`);
  const ok = await client.approveMilestone(id, m.index);
  console.log(`released  ${m.amount.padStart(3)}                 ${ok.explorerUrl}`);
}

const final = await client.getEscrow(id);
console.log(`\nstatus=${final.status} released=${final.releasedAmount} remaining=${final.remainingAmount}`);
if (final.status !== "Completed" || final.releasedAmount !== "500") process.exit(1);
