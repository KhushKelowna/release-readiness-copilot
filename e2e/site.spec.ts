import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { VERDICT_LABEL } from "../src/lib/decide.ts";
import { SCENARIOS } from "../src/lib/scenarios.ts";
import { routes, type Reply } from "../src/test/routes.ts";

/** The time the test site is built for (src/test/fixtures.ts). */
const NOW = new Date("2026-12-23T12:00:00Z");
const errors: string[] = [];

/** No test reaches the real sources: an address that is not listed is refused. */
async function open(page: Page, options: { now?: Date; replies?: Record<string, Reply> } = {}): Promise<void> {
  const table = routes();
  for (const [part, reply] of Object.entries(options.replies ?? {})) {
    for (const url of Object.keys(table)) if (url.includes(part)) table[url] = reply;
  }
  await page.route(/^https:/, async (route) => {
    const reply = table[route.request().url()];
    if (!reply || reply instanceof Error) return route.abort();
    await route.fulfill({ status: reply.status ?? 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(reply.body ?? {}) });
  });
  await page.clock.setFixedTime(options.now ?? NOW);
  await page.goto("/");
}

test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  // Chrome also logs refused requests as errors. One test causes those on purpose.
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text());
  });
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

test("REQ-SITE-001: answers first, then says what stands in the way", async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle("Can we ship today? No-go.");
  await expect(page.getByTestId("verdict")).toHaveText("No-go.");
  await expect(page.getByTestId("reason")).toHaveText("1 blocking check failed.");
  await expect(page.getByTestId("call-product")).toContainText("No-go");
  await expect(page.getByTestId("call-redteam")).toContainText("Go");
  await expect(page.getByTestId("brief-summary")).toHaveText("Synthetic brief for the browser tests.");
  await expect(page.getByTestId("risk-smoke")).toContainText("Failed on 2026-12-23");
  await expect(page.getByTestId("brief-by")).toContainText("Written by Claude");
  await expect(page.getByTestId(/^gate-/)).toHaveCount(17);
});

test("REQ-HIS-002: a day without a check is shown as a gap", async ({ page }) => {
  await open(page);
  await expect(page.locator("tbody tr")).toContainText(["No-go", "No check ran", "Go"]);
});

test("REQ-SITE-005: a hostile project name is shown as text", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("gate-scored-share")).toContainText("</script><img src=x onerror=alert(1)>");
  await expect(page.locator("img")).toHaveCount(0);
});

test("REQ-REH-001, REQ-REH-002: every rehearsal answers, says it is one, and leaves cleanly", async ({ page }) => {
  await open(page);
  for (const scenario of SCENARIOS) {
    await page.getByTestId(`scenario-${scenario.id}`).click();
    await expect(page.getByTestId("verdict")).toHaveText(`${VERDICT_LABEL[scenario.expected]}.`);
    await expect(page.getByTestId("source")).toContainText("Rehearsal with example data");
    await expect(page.getByTestId("verdict")).toBeInViewport();
    await expect(page).toHaveTitle(/^Rehearsal: /);
    await expect(page.getByText("Synthetic brief for the browser tests.")).toHaveCount(0);
  }
  await page.getByTestId("leave-rehearsal").click();
  await expect(page.getByTestId("verdict")).toHaveText("No-go.");
  await expect(page.getByTestId("source")).toContainText("Release candidate");
  await expect(page.getByTestId("brief-summary")).toBeVisible();
  await expect(page.getByTestId("recheck")).toBeFocused();
});

test("REQ-SITE-004: a new check from the browser replaces the answer", async ({ page }) => {
  const tests = Array.from({ length: 6 }, (_, i) => ({ testId: `s${i}`, name: `stable ${i}`, score: 0, label: "Stable" }));
  await open(page, { replies: { "projects/flaky-test-radar/tests": { body: { generatedAt: NOW.toISOString(), tests } } } });
  await page.getByTestId("recheck").click();
  await expect(page.getByTestId("note")).toHaveText("Checked just now. The answer changed to go.");
  await expect(page.getByTestId("verdict")).toHaveText("Go.");
  await expect(page.getByTestId("gate-smoke")).toContainText("Pass");
  await expect(page.getByTestId("brief-by")).toContainText("Written from the release policy");
});

test("REQ-SITE-004: a check that loses a source keeps the published answer", async ({ page }) => {
  await open(page, { replies: { "nightly.yml": { status: 500 } } });
  await page.getByTestId("recheck").click();
  await expect(page.getByTestId("note")).toContainText("Could not read every source (api.github.com returned 500");
  await expect(page.getByTestId("verdict")).toHaveText("No-go.");
  await expect(page.getByTestId("gate-smoke")).toContainText("Failed on 2026-12-23");
});

test("REQ-SITE-003: when the refresh stops running, the page stops giving an answer", async ({ page }) => {
  await open(page, { now: new Date("2026-12-25T12:00:00Z") });
  await expect(page.getByTestId("verdict")).toHaveText("Not enough evidence.");
  await expect(page.getByTestId("risk-smoke")).toContainText("The last check is too old (2026-12-23)");
});

test("REQ-SITE-002: fits the screen without scrolling sideways", async ({ page }) => {
  await open(page);
  for (const id of ["all-clear", "radar-down"]) {
    await page.getByTestId(`scenario-${id}`).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`REQ-SITE-002: has no detectable WCAG A or AA problems (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await open(page);
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    expect(await scan()).toEqual([]);
    for (const id of ["all-clear", "radar-down", "warnings-only"]) {
      await page.getByTestId(`scenario-${id}`).click();
      expect(await scan()).toEqual([]);
    }
  });
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("REQ-SITE-001: the answer is still readable", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("verdict")).toHaveText("No-go.");
    await expect(page.getByTestId("risk-smoke")).toBeVisible();
    // Buttons that would do nothing are not shown.
    await expect(page.getByTestId("recheck")).toBeHidden();
  });
});
