import { expect, test } from "@playwright/test";
import { installFakeWallet, newAccount } from "./fake-wallet";

test.describe("landing page", () => {
  test("shows the headline and the main actions", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Get paid for the work");
    await expect(page.getByRole("button", { name: "Connect wallet to start" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Verify an escrow" })).toBeVisible();
    await expect(page.getByText("Testnet", { exact: true })).toBeVisible();
  });

  test("lists every how-it-works step and reveals them as you scroll", async ({ page }) => {
    await page.goto("/");
    const steps = page.locator("#how-heading ~ ol > li");
    await expect(steps).toHaveCount(5);
    await steps.nth(4).scrollIntoViewIfNeeded();
    await expect(steps.nth(4)).toHaveAttribute("data-in", "");
  });

  test("shows all content when the visitor prefers reduced motion", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("#how-heading ~ ol > li").nth(4)).toHaveCSS("opacity", "1");
    await context.close();
  });

  test("opens one FAQ question at a time", async ({ page }) => {
    await page.goto("/");
    const questions = page.locator("details[name=faq]");
    await questions.nth(0).locator("summary").click();
    await expect(questions.nth(0)).toHaveAttribute("open", "");
    await questions.nth(2).locator("summary").click();
    await expect(questions.nth(2)).toHaveAttribute("open", "");
    await expect(questions.nth(0)).not.toHaveAttribute("open", "");
    await expect(page.locator("details[name=faq][open]")).toHaveCount(1);
  });
});

test.describe("accessibility basics", () => {
  test("the first Tab stop is a skip link that moves focus to the content", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
  });
});

test.describe("theme", () => {
  test.use({ colorScheme: "light" });

  test("the switch toggles the theme and remembers it after a reload", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const toggle = page.getByRole("switch", { name: "Dark mode" });
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await toggle.click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
  });
});

test.describe("navigation", () => {
  test("the verify page is public and asks for an escrow id", async ({ page }) => {
    await page.goto("/verify");
    await expect(page.getByRole("heading", { name: "Verify an escrow" })).toBeVisible();
    await expect(page.getByPlaceholder("e.g. 1")).toBeVisible();
  });

  test("an unknown page shows a friendly 404", async ({ page }) => {
    await page.goto("/this-page-does-not-exist");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });
});

test.describe("wallet", () => {
  test("a connected wallet shows its short address, and disconnecting signs out", async ({ browser }) => {
    const kp = newAccount();
    const context = await browser.newContext();
    await installFakeWallet(context, kp);
    const page = await context.newPage();
    await page.goto("/");
    const pk = kp.publicKey();
    await expect(page.locator(".tv-wallet-address")).toHaveText(`${pk.slice(0, 4)}…${pk.slice(-4)}`);
    await page.getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByRole("button", { name: "Connect wallet" }).first()).toBeVisible();
    await context.close();
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });

  for (const path of ["/", "/escrows/new", "/verify"]) {
    test(`${path} fits the screen and its controls are easy to tap`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();

      // Nothing sticks out sideways, so there is no horizontal scrolling.
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
      }));
      expect(widths.page).toBeLessThanOrEqual(widths.screen);

      // Buttons, the nav and form fields are at least 44px tall. Links inside a sentence are exempt.
      const tooSmall = await page.evaluate(() =>
        [...document.querySelectorAll("header a, header button, button, input, select")]
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.width > 1 && b.height > 0 && b.height < 43.5;
          })
          .map((e) => `${(e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 30)} (${Math.round(e.getBoundingClientRect().height)}px)`),
      );
      expect(tooSmall).toEqual([]);
    });
  }

  test("the mobile nav marks the current page", async ({ page }) => {
    await page.goto("/verify");
    await expect(page.locator("nav[aria-label='Main'] a[aria-current='page']:visible")).toHaveText("Verify");
  });

  test("a connected wallet's address stays on one line and the header fits", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    await installFakeWallet(context, newAccount());
    const page = await context.newPage();
    await page.goto("/");
    const address = page.locator(".tv-wallet-address");
    await expect(address).toBeVisible();
    const box = await address.boundingBox();
    expect(box!.height).toBeLessThan(30); // one line of 14px text, not two
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(widths[0]).toBeLessThanOrEqual(widths[1]);
    await context.close();
  });

  test("the dashboard keeps its tiles in two columns and its filter tabs on one row", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    await installFakeWallet(context, newAccount());
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByText("No escrows yet")).toBeVisible({ timeout: 30_000 });

    const tops = await page.evaluate(() => ({
      tiles: [...document.querySelectorAll("main .grid > *")].slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().top)),
      tabs: [...document.querySelectorAll("[role=tab]")].map((e) => Math.round(e.getBoundingClientRect().top)),
      page: document.documentElement.scrollWidth,
      screen: document.documentElement.clientWidth,
    }));
    expect(tops.tiles[0]).toBe(tops.tiles[1]); // two tiles per row, not four stacked rows
    expect(tops.tiles[2]).toBeGreaterThan(tops.tiles[0]);
    expect(new Set(tops.tabs).size).toBe(1); // every tab on the same line, none wrapped
    expect(tops.tabs).toHaveLength(6);
    expect(tops.page).toBeLessThanOrEqual(tops.screen);
    await context.close();
  });

  test("creating an escrow: a mistake brings its field into view, and oversized text is refused", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    await installFakeWallet(context, newAccount());
    const page = await context.newPage();
    await page.goto("/escrows/new");
    const create = page.getByRole("button", { name: "Create escrow" });

    // On a long phone form the error must not be left off-screen.
    await create.click();
    const first = page.getByPlaceholder("G…", { exact: true });
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("aria-invalid", "true");
    const box = await first.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(800);

    // Text the document service or the contract would reject is refused before anything is signed.
    await first.fill(newAccount().publicKey());
    await page.getByLabel("Terms of the work", { exact: true }).fill("y".repeat(50_001));
    await create.click();
    await expect(page.getByText(/limit is 50,000/)).toBeVisible();
    await page.getByLabel("Terms of the work", { exact: true }).fill("Fine terms.");
    await page.getByLabel(/1\. Title/).fill("x".repeat(129));
    await create.click();
    await expect(page.getByText(/Keep it under 128 bytes/)).toBeVisible();
    expect(page.url()).toMatch(/\/escrows\/new$/);
    await context.close();
  });
});

