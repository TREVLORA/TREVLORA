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

/** Text of any toasts on screen. The app reports failures there. */
async function toastText(page: Page): Promise<string> {
  return (await page.locator('[aria-live="polite"] > div').allInnerTexts()).join(" | ");
}

/**
 * Wait for the app to open the new escrow. If it reports a failure instead, stop at once and
 * say what it said, rather than waiting out the timeout with no explanation.
 */
async function waitForNewEscrow(page: Page): Promise<string> {
  const deadline = Date.now() + LONG.timeout;
  while (Date.now() < deadline) {
    if (/\/escrows\/\d+$/.test(page.url())) return page.url();
    const toasts = await toastText(page);
    if (/fail|error|couldn|rejected|denied|cannot|unable/i.test(toasts)) {
      throw new Error(`Creating the escrow failed. The app said: ${toasts}`);
    }
    await page.waitForTimeout(500);
  }
  throw new Error(`Timed out waiting for the escrow page. Toasts: ${(await toastText(page)) || "none"}`);
}

async function createAndFund(page: Page, freelancerKey: Keypair): Promise<string> {
  await page.goto("/escrows/new");
  await page.getByPlaceholder("G…", { exact: true }).fill(freelancerKey.publicKey());
  await page.getByLabel("Terms of the work", { exact: true }).fill(TERMS);
  await page.getByRole("button", { name: "Create escrow" }).click();
  const url = await waitForNewEscrow(page);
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
  await A.getByLabel("Terms of the work", { exact: true }).fill(TERMS);
  await A.getByRole("button", { name: "Create escrow" }).click();
  escrowUrl = await waitForNewEscrow(A);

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
  // Fresh accounts, so this test never races the previous one's last transaction.
  const disputeClient = newAccount();
  const disputeFreelancer = newAccount();
  await Promise.all([disputeClient, disputeFreelancer].map(fundWithFriendbot));

  const A = await person(disputeClient);
  const url = await createAndFund(A, disputeFreelancer);

  // Raising a dispute asks first, in an in-app modal rather than a native dialog.
  await A.getByRole("button", { name: "Raise dispute" }).first().click();
  await A.getByRole("dialog").getByRole("button", { name: "Raise dispute" }).click();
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

test("the client's open page picks up the freelancer's delivery without a reload", async () => {
  const refreshClient = newAccount();
  const refreshFreelancer = newAccount();
  await Promise.all([refreshClient, refreshFreelancer].map(fundWithFriendbot));

  const A = await person(refreshClient);
  const url = await createAndFund(A, refreshFreelancer);
  await expect(A.getByText("Awaiting review")).toHaveCount(0);

  const B = await person(refreshFreelancer);
  await B.goto(url);
  await B.getByRole("button", { name: "Sign in to view" }).click();
  await expect(B.getByText("Build a 3-page website.")).toBeVisible(LONG);
  await B.getByPlaceholder("https://…").first().fill(LINK);
  await B.getByRole("button", { name: "Submit delivery" }).first().click();
  await expect(B.getByText("Awaiting review")).toBeVisible(LONG);

  // A never reloads. Coming back to the tab (a focus event) makes the page refetch the escrow.
  await A.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(A.getByText("Awaiting review")).toBeVisible(LONG);
});

test("an encrypted escrow: the freelancer opens the shared link, reads the terms and delivers, and the client reads the delivery", async () => {
  const encClient = newAccount();
  const encFreelancer = newAccount();
  await Promise.all([encClient, encFreelancer].map(fundWithFriendbot));

  const A = await person(encClient);
  await A.goto("/escrows/new");
  await A.getByPlaceholder("G…", { exact: true }).fill(encFreelancer.publicKey());
  await A.getByLabel(/Encrypt the terms and deliveries end to end/).check();
  await A.getByLabel("Terms of the work", { exact: true }).fill(TERMS);
  await A.getByRole("button", { name: "Create escrow" }).click();
  const url = await waitForNewEscrow(A);
  await expect(A.getByText("Matches the fingerprint recorded on-chain")).toBeVisible(LONG);
  await expect(A.getByRole("paragraph").filter({ hasText: "Build a 3-page website." })).toBeVisible(LONG);
  await A.getByRole("button", { name: /^Fund / }).click();
  await expect(A.getByText("In progress").first()).toBeVisible(LONG);

  // The link carries the key in its fragment. Without it the freelancer sees only a locked document.
  const link = await A.getByLabel("Link with the document key").inputValue();
  expect(new URL(link).hash).toMatch(/^#k=[A-Za-z0-9_-]{43}$/);

  const B = await person(encFreelancer);
  await B.goto(url);
  await B.getByRole("button", { name: "Sign in to view" }).click();
  await expect(B.getByText("This document is encrypted.")).toBeVisible(LONG);
  await expect(B.getByText("Build a 3-page website.")).toHaveCount(0);

  await B.goto(link);
  await expect(B.getByText("Build a 3-page website.")).toBeVisible(LONG);
  await expect(B.getByText("Encrypted end to end")).toBeVisible(LONG);
  // The key was moved out of the address bar.
  expect(B.url()).not.toContain("#k=");

  await B.getByPlaceholder("https://…").first().fill(LINK);
  await B.getByRole("button", { name: "Submit delivery" }).first().click();
  await expect(B.getByText("Awaiting review")).toBeVisible(LONG);

  // The client reads the decrypted delivery with the key saved in their browser.
  await A.reload();
  await expect(A.locator(`a[href="${LINK}"]`)).toBeVisible(LONG);
});
