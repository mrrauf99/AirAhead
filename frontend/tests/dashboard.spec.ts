import { test, expect } from "@playwright/test";
import { archiveReport, fulfillArchive, stubArchive } from "./archiveStub";

test.beforeEach(async ({ page }) => {
  await stubArchive(page);
});
test("archive remains legible at desktop, tablet and phone widths", async ({
  page,
}, info) => {
  await page.goto("/?view=historical");
  // The first load can be slow while the rest of the suite shares the server.
  await expect(page.getByText("Moderate")).toBeVisible({ timeout: 15_000 });
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: info.outputPath(width + ".png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.body.clientWidth,
      ),
    ).toBe(0);
    await expect(page.locator(".summary h2")).toContainText(
      "Archived forecast",
    );
    await expect(
      page.getByText("Historical archive", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".mode a[aria-current=page]")).toHaveText("Historical");
    await expect(page.locator("header")).not.toContainText(
      /Historical archive|Visit AirNow/,
    );
    if (width > 920) {
      const active = page.locator("header [aria-current=page]");
      await expect(active).toHaveText("Historical");
      const underlineGap = await active.evaluate((link) => {
        const range = document.createRange();
        range.selectNodeContents(link);
        const line = getComputedStyle(link, "::after");
        return (
          link.getBoundingClientRect().bottom -
          parseFloat(line.bottom) -
          parseFloat(line.height) -
          range.getBoundingClientRect().bottom
        );
      });
      expect(underlineGap).toBeGreaterThan(0);
      expect(underlineGap).toBeLessThanOrEqual(8);
    }
    await expect(page.locator(".issuance")).toContainText("Jun 20, 2023");
    await expect(page.locator(".summary")).toContainText("Jun 21, 2023");
  }
});
test("issue day and exact next-day comparison", async ({ page }) => {
  const api = page.waitForResponse((r) => r.url().includes("/api/forecast"));
  await page.goto("/?view=historical");
  const result = await (await api).json();
  expect(result).toMatchObject({
    historical: true,
    method: "lightgbm",
    issue: "2023-06-20",
    target: "2023-06-21",
    predicted: 83,
    category: 1,
    observed: 100,
  });
  await expect(page.locator(".quantity strong")).toHaveText(
    String(result.predicted),
  );
  await expect(page.locator(".observed b")).toHaveText(String(result.observed));
  await page.getByText("7D").click();
  await expect(page.locator(".history .period")).toContainText("Jun 14");
  await page.getByText("30D").click();
  await expect(page.locator(".history .period")).toContainText("May 22");
  await page.getByRole("button", { name: "Next target date" }).click();
  await expect(page.locator(".quantity strong")).toHaveText("86");
  await expect(page.locator(".history .period")).toContainText("May 23");
  await expect(page.locator(".summary")).toContainText("Jun 22, 2023");
  await page.getByText("Target date").click();
  await page.getByRole("button", { name: /June 30/ }).click();
  await expect(page.locator(".quantity strong")).toHaveText("100");
  await expect(page.getByText("Moderate")).toBeVisible();
  await page.locator("header").getByText("AQI guide").click();
  await expect(
    page.getByRole("table", { name: "AQI categories" }).locator("tbody tr"),
  ).toHaveCount(6);
  await page.locator("header").getByRole("link", { name: "Historical" }).click();
  await expect(page.locator(".dates")).toContainText("Jun 30, 2023");
  await expect(page.locator(".history .period")).toContainText("May 31");
});
test("county search by state name, repeated names, and missing coverage", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=historical");
  await page.getByText("Los Angeles County, CA").click();
  const search = page.getByRole("textbox");
  await search.fill("Washington County");
  await expect
    .poll(() => page.locator(".results button").count())
    .toBeGreaterThan(1);
  await search.fill("Dona Ana");
  await expect(page.getByText("Doña Ana County, NM")).toBeVisible();
  await search.fill("Connecticut");
  await expect(page.getByText(/No matching county/)).toBeVisible();
  await search.fill("Baldwin Alabama");
  await page.getByText("Baldwin County, AL").click();
  await expect(page.locator("h1")).toContainText("Baldwin County, AL");
  await expect(page.locator(".history")).toBeVisible();
  await page.locator("footer").getByRole("link", { name: "About", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("h1")).toHaveText("About AirAhead");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Historical", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Baldwin County, AL");
});
test("a missing reading never rolls forward to the next available observation", async ({
  page,
}) => {
  await page.goto("/?view=historical");
  await page.getByText("Los Angeles County, CA").click();
  await page.getByRole("textbox").fill("Galveston TX");
  await page.getByText("Galveston County, TX").click();
  await expect(page.locator(".summary")).toContainText("Forecast unavailable");
  await expect(page.locator(".plot")).toContainText("Gaps");
  await page.getByRole("button", { name: "Previous target date" }).click();
  await expect(page.locator(".quantity strong")).toHaveText("61");
  await expect(page.locator(".observed b")).toHaveText("unavailable");
});

test("county search moves between the input and results with the keyboard", async ({
  page,
}) => {
  await page.goto("/?view=historical");
  const trigger = page.locator("h1 button");
  await trigger.press("Enter");
  const search = page.getByRole("textbox", { name: "County or state" });
  await search.fill("Washington County");
  const results = page.locator(".results button");
  const second = results.nth(1);
  await expect(second).toBeVisible();
  const county = await second.innerText();

  await page.keyboard.press("ArrowDown");
  await expect(results.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(second).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveText(county);
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await search.fill("01003");
  await expect(results).toHaveText(["Baldwin County, AL"]);
  await search.press("Enter");
  await expect(trigger).toHaveText("Baldwin County, AL");
});

test("retry recovers a failed forecast without losing the selection", async ({
  page,
}) => {
  await page.goto("/?view=historical");
  await page.getByRole("button", { name: "7D" }).click();
  await page.route(
    "**/api/forecast?**",
    (route) => route.fulfill({ status: 503 }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Next target date" }).click();
  await expect(page.getByText("The archive is unavailable.")).toBeVisible();
  await expect(page.locator(".quantity, .observed, .history")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".quantity strong")).toHaveText("86");
  await expect(page.locator(".dates")).toContainText("Jun 22, 2023");
  await expect(page.locator(".history .period")).toContainText("Jun 15");
});

test("historical label and next-day dates stay visible while a new forecast loads", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=historical");
  await expect(page.locator(".quantity strong")).toHaveText("83");
  const url = "**/api/forecast?**target=2023-06-30";
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route(url, async (route) => {
    await pending;
    await fulfillArchive(route);
  });
  const label = page.getByText("Historical archive", { exact: true });
  const heading = page.locator(".summary h2");
  await page.getByText("Target date").click();
  await page.getByRole("button", { name: /June 30/ }).click();
  const response = page.waitForResponse(url);
  try {
    await expect(page.getByText("Loading archive…")).toBeVisible();
    await expect(label).toBeVisible();
    await expect(page.locator(".dates")).toContainText("Jun 30, 2023");
    await expect(heading).toBeVisible();
    await expect(heading).toContainText("Archived forecast");
    await expect(heading).toContainText("Jun 30, 2023");
    await expect(page.locator(".quantity, .observed")).toHaveCount(0);
  } finally {
    resume();
  }

  const report = await (await response).json();
  expect(report).toMatchObject({
    historical: true,
    issue: "2023-06-29",
    target: "2023-06-30",
  });
  await expect(page.locator(".quantity strong")).toHaveText(
    String(report.predicted),
  );
  await expect(label).toBeVisible();
  await expect(heading).toContainText("Jun 30, 2023");
});

test("a date change rejects a forecast marked nonhistorical", async ({
  page,
}) => {
  await page.goto("/?view=historical");
  await expect(page.locator(".quantity strong")).toHaveText("83");
  await page.route("**/api/forecast?**", (route) =>
    route.fulfill({
      json: { ...archiveReport(route.request().url()), historical: false },
    }),
  );
  await page.getByRole("button", { name: "Next target date" }).click();
  await expect(page.getByText("The archive is unavailable.")).toBeVisible();
  await expect(
    page.getByText("Historical archive", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".quantity, .observed, .guidance")).toHaveCount(0);
});

test("research horizon preserves target and moves the history cutoff", async ({
  page,
}) => {
  await page.goto("/?view=historical");
  await expect(page.locator(".observed")).toContainText("Absolute error 17");
  await expect(page.locator(".split")).toContainText("Validation");
  await page.getByRole("combobox", { name: "Forecast horizon" }).click();
  await page.getByRole("option", { name: "7 days", exact: true }).click();
  await expect(page.locator(".issuance")).toContainText("Jun 14, 2023");
  await expect(page.locator(".summary h2")).toContainText("Jun 21, 2023");
  await expect(page.locator(".quantity strong")).toHaveText("71");
  await expect(page.locator(".split")).toContainText("Unseen test");
  const header = page.locator("header");
  await header.getByRole("link", { name: "County forecast" }).click();
  await expect(page.locator(".summary, .history")).toHaveCount(0);
  await header.getByRole("link", { name: "Historical" }).click();
  await expect(page.locator(".quantity strong")).toHaveText("71");
});
