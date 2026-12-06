import { expect, test, type Page, type Route } from "@playwright/test";
import { band, historyLength, horizon } from "../src/city/air";

test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  let atlantaRequests = 0;
  await page.route("**/api/city/air-quality?**", (route) => {
    const city = new URL(route.request().url()).searchParams.get("city");
    if (city === "atlanta" && ++atlantaRequests === 1) {
      return route.fulfill({ status: 503 });
    }
    const updated = Math.floor(Date.now() / 1000);
    const reference = Math.floor(updated / 3600) * 3600;
    const aqi =
      city === "fresno"
        ? 520
        : city === "rancho-santa-margarita"
          ? 101
          : city === "atlanta"
            ? 72
            : 118;
    return route.fulfill({
      json: {
        city,
        updated,
        reference,
        source: "open_meteo_cams_global",
        hours: Array.from(
          { length: historyLength + horizon + 1 },
          (_, index) => {
            const offset = index - historyLength;
            const missing =
              city === "boise" || (city === "portland-me" && offset === 4);
            return {
              at: reference + offset * 3600,
              aqi: missing
                ? null
                : Math.max(0, aqi - (offset > 0 ? offset % 13 : 0)),
              values: missing
                ? [null, null, null, null, null, null]
                : [14, 20, 10, 7, 3, 141],
            };
          },
        ),
      },
    });
  });
});

test("hourly forecast displays a real Open-Meteo response", async ({
  page,
}, info) => {
  test.skip(!process.env.LIVE_SMOKE, "Requires access to Open-Meteo");
  await page.unroute("**/api/city/air-quality?**");
  await page.setViewportSize({ width: 390, height: 844 });
  const request = page.waitForResponse("**/api/city/air-quality?**");
  await page.goto("/");
  const response = await request;
  expect(response.ok()).toBeTruthy();
  const outlook = await response.json();
  expect(outlook.source).toBe("open_meteo_cams_global");
  expect(outlook.hours).toHaveLength(85);
  const current = outlook.hours[historyLength];
  expect(Number.isInteger(current.aqi)).toBeTruthy();
  await expect(page.locator(".city-value strong")).toHaveText(
    String(current.aqi),
  );
  await expect(page.locator(".city-status")).toContainText(
    "Modeled hourly AQI",
  );
  await page.getByRole("slider").press("End");
  await expect(page.locator(".city-time")).toContainText("Forecast");
  await page.screenshot({
    path: info.outputPath("hourly-live.png"),
    fullPage: true,
  });
});

async function search(page: Page, name: string) {
  const box = page.getByRole("combobox");
  await box.fill(name);
  await box.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
}

test("EPA categories use exact boundaries and preserve AQI above 500", () => {
  expect(
    [0, 50, 51, 100, 101, 150, 151, 200, 201, 300, 301, 500, 520].map(band),
  ).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5]);
});

test("city AQI comes from the hourly endpoint and updates across the timeline", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(r.url());
  });
  await page.goto("/");
  await expect(page.locator(".city-status")).toContainText(
    "Modeled hourly AQI",
  );
  await expect(page.locator(".city-value")).toContainText("118");
  await expect(page.locator(".city-value")).toContainText(
    "Unhealthy for Sensitive Groups",
  );
  await expect(page.locator("dd")).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Pause motion" })).toHaveCount(
    0,
  );
  await page.locator(".city-window button").click();
  const slider = page.getByRole("slider");
  await expect(slider).toBeFocused();
  const start = Number(await slider.inputValue());
  expect(start).toBeGreaterThan(0);
  expect(start).toBeLessThan(24);
  await expect(page.locator(".city-time")).toContainText("Forecast");
  await slider.press("End");
  await expect(page.locator(".city-compare")).toBeVisible();
  await expect(page.locator(".plot-window")).toBeVisible();
  await expect(slider).toHaveValue("72");
  await expect(page.getByRole("button", { name: "Next hour" })).toBeDisabled();
  await expect(page.locator("#advice .category")).toHaveText(
    await page
      .locator(".city-value .category")
      .innerText()
      .then((t) => t.replaceAll("\n", " ")),
  );
  await slider.press("Home");
  await expect(slider).toHaveValue("0");
  await page.getByRole("link", { name: "Activity advice" }).click();
  await page.getByRole("tab", { name: "Everyone" }).press("ArrowRight");
  await expect(page.getByRole("tabpanel")).toContainText(
    "Reduce long or strenuous activity",
  );
  const everyone = page.getByRole("tab", { name: "Everyone" });
  const sensitive = page.getByRole("tab", { name: "Sensitive groups" });
  await sensitive.press("ArrowRight");
  await expect(everyone).toBeFocused();
  await everyone.press("ArrowLeft");
  await expect(sensitive).toBeFocused();
  await sensitive.press("Home");
  await expect(everyone).toBeFocused();
  await everyone.press("End");
  await expect(sensitive).toHaveAttribute("aria-selected", "true");
  await page.getByText("Hourly readings", { exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(85);
  expect(calls.map((url) => new URL(url).pathname)).toEqual([
    "/api/city/air-quality",
  ]);
});

test("keyboard city matching, missing readings, retries and no coverage", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.getByRole("combobox");
  await input.fill("Portland");
  await expect(page.getByRole("option")).toHaveCount(2);
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(page.locator("h1")).toHaveText("Portland, ME");
  await expect(page.getByRole("slider")).toBeVisible();
  for (let i = 0; i < 4; i++)
    await page.getByRole("slider").press("ArrowRight");
  await expect(page.locator(".city-verdict")).toContainText("No AQI estimate");
  await expect(page.locator(".city-value .category")).toHaveCount(0);
  await expect(page.locator("dd").first()).toHaveText("Unavailable");
  await search(page, "Atlanta");
  await page.getByRole("button", { name: "Change city" }).click();
  await expect(input).toBeFocused();
  await input.press("Escape");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".city-value")).toContainText("72");
  await search(page, "Boise");
  await expect(page.locator(".city-empty")).toContainText(
    "No hourly AQI estimates",
  );
  await input.fill("no such city");
  await expect(page.locator(".city-options").getByRole("status")).toContainText(
    "No matching city",
  );
  await input.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
});

test("offline uses the last retrieved estimate and reconnect restores the timeline", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.locator(".city-value")).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator(".city-time")).toContainText("Last estimate");
  await expect(page.getByRole("slider")).toHaveCount(0);
  await search(page, "Miami");
  await expect(page.locator(".city-empty")).toContainText("Offline");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".city-empty")).toContainText("Still offline");
  await context.setOffline(false);
  await expect(page.getByRole("slider")).toBeVisible();
});

test("an upstream failure after reconnect labels the saved hourly estimate", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("slider")).toBeVisible();
  const current = await page.locator(".city-value strong").innerText();
  const reject = (route: Route) => route.fulfill({ status: 503 });
  await context.setOffline(true);
  await expect(page.locator(".city-time")).toContainText("Last estimate");
  await page.route("**/api/city/air-quality?**", reject);
  const failed = page.waitForResponse("**/api/city/air-quality?**");
  await context.setOffline(false);
  expect((await failed).status()).toBe(503);
  await expect(page.locator(".city-time")).toContainText("Last estimate");
  await expect(page.locator(".city-value strong")).toHaveText(current);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await page.unroute("**/api/city/air-quality?**", reject);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("slider")).toBeVisible();
});

test("a failed load stays readable above the skyline on phones", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/city**", (route) => route.fulfill({ status: 500 }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  const clearance = await page.evaluate(() => {
    const hero = document.querySelector(".city-hero")!;
    const art = parseFloat(getComputedStyle(hero, "::before").height);
    const message = document.querySelector(".city-empty")!;
    // The skyline fades in over its top half, so text must end above that.
    return (
      hero.getBoundingClientRect().bottom -
      art / 2 -
      message.getBoundingClientRect().bottom
    );
  });
  expect(clearance).toBeGreaterThanOrEqual(0);
});

test("the skyline stays static with motion enabled", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 390, height: 844 });
  const asset = page.waitForResponse("**/skyline-hero-mobile.webp");
  await page.goto("/");
  expect((await asset).ok()).toBeTruthy();
  const hero = page.locator(".city-hero");
  await expect(hero.locator("canvas")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /pause motion|resume motion/i }),
  ).toHaveCount(0);
  await expect(hero).not.toContainText(/\bdemo\b|AirNow/i);
  await page.getByRole("button", { name: "Next hour" }).click();
  await expect(page.getByRole("slider")).toHaveValue("1");
});

for (const width of [320, 390, 768, 1440]) {
  test("hazardous and long city names at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.goto("/");
    await search(page, "Fresno");
    await expect(page.locator(".city-value")).toContainText("520");
    await expect(page.locator(".city-value")).toContainText("Hazardous");
    await expect(page.locator(".city-verdict")).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await expect(page.locator(".city")).toHaveAttribute("data-theme", "dark");
    await search(page, "Rancho Santa Margarita");
    await expect(page.locator(".city-value")).toContainText("101");
    await expect(page.locator(".city-verdict")).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  });
}
