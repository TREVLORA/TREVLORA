/**
 * Developer sandbox: funded Testnet accounts and sample escrows in every
 * state you need to build against, in one command.
 *
 *   TREVLORA_CONTRACT_ID=C... pnpm --filter @trevlora/example-sandbox start
 *
 * It creates a client, a freelancer and an arbiter (Friendbot-funded, native
 * XLM), then seeds three escrows:
 *
 *   A  Funded, first milestone Submitted      -> build your approve / reject UI
 *   B  Funded, first milestone Disputed       -> build your dispute UI (arbiter set)
 *   C  Created but not funded                 -> build your fund / cancel UI
 *
 * The secrets are written to sandbox.json (gitignored). They are Testnet
 * throwaways: never reuse them anywhere that holds value.
 */
import { writeFileSync } from "node:fs";
import { Asset, Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Trevlora, TESTNET } from "@trevlora/sdk";

const contractId = process.env.TREVLORA_CONTRACT_ID ?? "CDVAWSRRRQN575G2LVJ6KDWLBAF2SLFWKAOIC2HJD4BZ25TSGA2GZTNL";
const token = Asset.native().contractId(TESTNET.networkPassphrase);

async function account(label: string): Promise<Keypair> {
  const kp = Keypair.random();
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot failed for ${label}: ${res.status}`);
  console.log(`${label.padEnd(11)} ${kp.publicKey()}`);
  return kp;
}

const as = (kp: Keypair) =>
  new Trevlora({ contractId, publicKey: kp.publicKey(), ...basicNodeSigner(kp, TESTNET.networkPassphrase) });

const clientKp = await account("client");
const freelancerKp = await account("freelancer");
const arbiterKp = await account("arbiter");
const client = as(clientKp);
const freelancer = as(freelancerKp);

const milestones = [
  { title: "Design", amount: "100" },
  { title: "Build", amount: "200" },
];
const base = { freelancer: freelancerKp.publicKey(), token, milestones };

// A: waiting for the client's review
const a = (await client.createEscrow({ ...base, terms: "Sandbox escrow A: delivery awaiting review." })).value;
await client.fundEscrow(a);
await freelancer.submitMilestone(a, 0, "https://example.com/sandbox/a/0");

// B: a frozen milestone with an arbiter who can split it
const b = (
  await client.createEscrow({ ...base, arbiter: arbiterKp.publicKey(), terms: "Sandbox escrow B: disputed milestone." })
).value;
await client.fundEscrow(b);
await freelancer.submitMilestone(b, 0, "https://example.com/sandbox/b/0");
await client.raiseDispute(b, 0);

// C: not funded yet
const c = (await client.createEscrow({ ...base, terms: "Sandbox escrow C: waiting to be funded." })).value;

writeFileSync(
  new URL("./sandbox.json", import.meta.url),
  JSON.stringify(
    {
      contractId,
      network: "testnet",
      accounts: {
        client: { publicKey: clientKp.publicKey(), secret: clientKp.secret() },
        freelancer: { publicKey: freelancerKp.publicKey(), secret: freelancerKp.secret() },
        arbiter: { publicKey: arbiterKp.publicKey(), secret: arbiterKp.secret() },
      },
      escrows: { submitted: String(a), disputed: String(b), unfunded: String(c) },
    },
    null,
    2,
  ),
);

console.log(`\nSeeded escrows: #${a} (submitted), #${b} (disputed), #${c} (unfunded)`);
console.log("Keys saved to examples/sandbox/sandbox.json. Inspect them with:");
console.log(`  pnpm --filter @trevlora/cli start get ${a}`);
