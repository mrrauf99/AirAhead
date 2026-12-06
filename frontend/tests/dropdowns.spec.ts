import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  // Exercise the archive controls without running a historical prediction.
  await page.route("**/api/forecast?**", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.route("**/api/availability?**", (route) =>
    route.fulfill({ json: { observed: [], predictable: [] } }),
  );
});

test("only model forecasts are offered in either view", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const county = { name: "Baldwin County", state: "AL", geoid: "01003" };
  await page.route("**/api/live/counties", (route) =>
    route.fulfill({ json: [county] }),
  );
  await page.route("**/api/live/forecast?**", (route) =>
    route.fulfill({
      json: { method: "airnow", historical: false, county, forecasts: [] },
    }),
  );
  await page.goto("/?view=future");
  await expect(page.locator(".mode a")).toHaveText([
    "Hourly forecast",
    "County forecast",
    "Historical",
  ]);
  await expect(page.locator(".notice")).toContainText(
    "AirAhead forecasts are unavailable",
  );
  await expect(page.locator(".quantity")).toHaveCount(0);
  await page.getByRole("link", { name: "Historical" }).click();
  await expect(
    page.getByText("Historical archive", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".mode a")).toHaveText([
    "Hourly forecast",
    "County forecast",
    "Historical",
  ]);
  expect(requests.filter((url) => url.includes("/api/airnow/"))).toEqual([]);
});

for (const width of [320, 390, 768, 1440]) {
  test(`keyboard and pointer dropdowns at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 850 });
    await page.goto("/?view=historical");
    const field = (name: string) =>
      page.getByRole("combobox", { name, exact: true });
    const option = (name: string) =>
      page.getByRole("option", { name, exact: true });
    const list = page.getByRole("listbox");
    const dialog = page.getByRole("dialog");
    const inspect = async (name: string) => {
      await expect(list).toBeInViewport({ ratio: 0.99 });
      await expect(
        page.getByRole("option", { selected: true }),
      ).toBeInViewport();
      await page.screenshot({ path: info.outputPath(name + ".png") });
    };

    const horizon = field("Forecast horizon");
    await horizon.press("Enter");
    await inspect("horizon");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(horizon).toContainText("30 days");
    await expect(page.locator(".issuance")).toContainText("Research model");
    await expect(horizon).toBeFocused();
    await page.locator(".dates button").first().click();
    await field("Year").click();
    await inspect("year");
    await option("2019").click();
    await field("Month").click();
    await inspect("month");
    await option("September").click();
    await expect(field("Year")).toHaveText("2019");
    await expect(field("Month")).toHaveText("September");
    await page.getByRole("button", { name: /September 10/ }).click();
    await expect(page.locator(".dates")).toContainText("Sep 10, 2019");
    await page.locator("h1 button").click();
    const state = field("State");
    await expect(page.locator(".results button").first()).toBeVisible();
    await state.click();
    await inspect("state");
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(state).toBeFocused();
    await state.press("Enter");
    await option("Alabama").click();
    await expect(state).toHaveText("Alabama");
    await expect(page.locator(".results button").first()).toContainText(", AL");
    await expect(
      page.locator(".results button").filter({ hasNotText: ", AL" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("h1 button")).toBeFocused();
  });
}
