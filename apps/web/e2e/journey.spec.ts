import { expect, test, type Browser, type Page } from "@playwright/test";
import type { Keypair } from "@stellar/stellar-sdk";
import { fundWithFriendbot, newAccount, personPage } from "./fake-wallet";

/**
 * The real wallet-to-payment journey on Stellar Testnet, with a fake wallet per person.
 * Needs the document service running, network access and Friendbot, so it only runs
 * when E2E_TESTNET=1. Keys are generated for each run and nothing is committed.
 *
 * Not covered here: claiming payment after a review period. The shortest period is
 * three days, so it can't run live; the contract tests cover it with a controlled clock.
 */
test.skip(!process.env.E2E_TESTNET, "Set E2E_TESTNET=1 to run the Testnet journey");
test.describe.configure({ mode: "serial" });

const TERMS = "Build a 3-page website.\nAcceptance: responsive, accessible.";
const LINK = "https://example.com/design-v1";
const LONG = { timeout: 90_000 };

let client: Keypair;
let freelancer: Keypair;
let stranger: Keypair;
let browserRef: Browser;
let escrowUrl = "";
const pages: Page[] = [];

async function person(kp: Keypair): Promise<Page> {
  const page = await personPage(browserRef, kp);
  pages.push(page);
  return page;
}

async function createAndFund(page: Page, freelancerKey: Keypair): Promise<string> {
  await page.goto("/escrows/new");
  await page.getByPlaceholder("G…", { exact: true }).fill(freelancerKey.publicKey());
  await page.locator("textarea").fill(TERMS);
  await page.getByRole("button", { name: "Create escrow" }).click();
  await page.waitForURL(/\/escrows\/\d+$/, LONG);
  const url = page.url();
  await expect(page.getByText("Waiting for the client to fund")).toBeVisible(LONG);
  await page.getByRole("button", { name: /^Fund / }).click();
  await expect(page.getByText("In progress").first()).toBeVisible(LONG);
  return url;
}

test.beforeAll(async ({ browser }) => {
  browserRef = browser;
  client = newAccount();
  freelancer = newAccount();
  stranger = newAccount();
  await Promise.all([client, freelancer, stranger].map(fundWithFriendbot));
});

test.afterAll(async () => {
  await Promise.all(pages.map((p) => p.context().close()));
});

test("client creates and funds, freelancer delivers, client approves and pays", async () => {
  const A = await person(client);
  await A.goto("/escrows/new");
  await A.getByPlaceholder("G…", { exact: true }).fill(freelancer.publicKey());
  await A.locator("textarea").fill(TERMS);
  await A.getByRole("button", { name: "Create escrow" }).click();
  await A.waitForURL(/\/escrows\/\d+$/, LONG);
  escrowUrl = A.url();

  // The terms were stored by the document service and re-checked against the on-chain hash.
  await expect(A.getByText("Waiting for the client to fund")).toBeVisible(LONG);
  await expect(A.getByText("Matches the fingerprint recorded on-chain")).toBeVisible(LONG);

  await A.getByRole("button", { name: /^Fund / }).click();
  await expect(A.getByText("In progress").first()).toBeVisible(LONG);

  // The freelancer must sign in before reading private documents.
  const B = await person(freelancer);
  await B.goto(escrowUrl);
  await B.getByRole("button", { name: "Sign in to view" }).click();
  await expect(B.getByText("Build a 3-page website.")).toBeVisible(LONG);

  // A new escrow has three milestones; deliver the first.
  await B.getByPlaceholder("https://…").first().fill(LINK);
  await B.getByRole("button", { name: "Submit delivery" }).first().click();
  await expect(B.getByText("Awaiting review")).toBeVisible(LONG);
  await expect(B.locator(`a[href="${LINK}"]`)).toBeVisible(LONG);

  // The client sees the delivery, verified, and pays it.
  await A.reload();
  await expect(A.locator(`a[href="${LINK}"]`)).toBeVisible(LONG);
  await A.getByRole("button", { name: "Approve and pay" }).first().click();
  await expect(A.getByText("Paid").first()).toBeVisible(LONG);
});

test("a stranger sees the public escrow but none of its documents", async () => {
  const C = await person(stranger);
  await C.goto(escrowUrl);
  await expect(C.getByText("Milestones")).toBeVisible(LONG);
  await expect(C.getByText("Build a 3-page website")).toHaveCount(0);
  await expect(C.getByText("Agreement terms")).toHaveCount(0);
});

test("a dispute freezes a milestone until the client concedes", async () => {
  const A = await person(client);
  A.on("dialog", (d) => d.accept());
  const url = await createAndFund(A, freelancer);

  await A.getByRole("button", { name: "Raise dispute" }).first().click();
  await expect(A.getByText(/Payment is frozen until it.s settled/)).toBeVisible(LONG);
  await expect(A.getByText("Disputed").first()).toBeVisible(LONG);

  await A.getByRole("button", { name: /^Concede: pay freelancer/ }).click();
  await expect(A.getByText(/Payment is frozen until it.s settled/)).toHaveCount(0, LONG);
  await expect(A.getByRole("button", { name: /^Concede/ })).toHaveCount(0);
  await expect(A.getByText("Settled").first()).toBeVisible(LONG);

  // The settlement is on-chain: a fresh load still shows it, and the other milestones are untouched.
  await A.goto(url);
  await expect(A.getByText("Settled").first()).toBeVisible(LONG);
  await expect(A.getByText("In progress").first()).toBeVisible(LONG);
});
