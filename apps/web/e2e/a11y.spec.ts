import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Automated accessibility checks with axe. They find the mechanical problems (contrast, names,
 * labels, landmarks, duplicate ids). They do not replace trying the app with a keyboard and a
 * screen reader. The build fails on serious and critical violations; lesser ones are listed in
 * the report without failing.
 */
const BLOCKING = ["serious", "critical"] as const;

// Fades and slides are mid-way on screen for a moment, and axe would measure the half-faded colours.
// The app shows everything at once for a visitor who prefers reduced motion, so scan that way.
test.use({ contextOptions: { reducedMotion: "reduce" } });

async function scan(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const describe = (v: (typeof results.violations)[number]) =>
    `${v.impact}: ${v.id} (${v.help})\n` +
    v.nodes
      .slice(0, 4)
      .map((n) => `    ${n.target.join(" ")}\n      ${n.html.slice(0, 140)}\n      ${(n.any[0]?.message ?? n.failureSummary ?? "").split("\n")[0].slice(0, 220)}`)
      .join("\n");
  const blocking = results.violations.filter((v) => BLOCKING.includes(v.impact as (typeof BLOCKING)[number]));
  for (const v of results.violations.filter((v) => !blocking.includes(v))) console.log(`[axe, not blocking] ${describe(v)}`);
  expect(blocking.map(describe), "serious or critical accessibility violations").toEqual([]);
}

const pages: [string, string][] = [
  ["landing page", "/"],
  ["verify page", "/verify"],
  ["settings page", "/settings"],
  ["create-escrow page (not connected)", "/escrows/new"],
  ["an escrow that is not valid", "/escrows/abc"],
  ["page not found", "/no-such-page"],
];

for (const [name, path] of pages) {
  test(`${name} has no serious accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await scan(page);
  });
}

test("landing page in dark mode has no serious accessibility violations", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await scan(page);
});

test("the FAQ with a question open has no serious accessibility violations", async ({ page }) => {
  await page.goto("/");
  await page.locator("details[name=faq] summary").first().click();
  await scan(page);
});
