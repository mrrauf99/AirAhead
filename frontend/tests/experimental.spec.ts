import { test, expect } from "@playwright/test";

const county = {
  name: "Baldwin County",
  state: "AL",
  geoid: "01003",
  ready: true,
  validated_leads: [3],
};
const sample = {
  historical: false,
  experimental: true,
  source: "open_meteo_cams_global",
  method: "lightgbm",
  county,
  issue: "2026-12-28",
  through: "2026-12-27",
  offset: -6,
  expires_at: new Date(Date.now() + 600000).toISOString(),
  checked: "2026-12-28T14:10:00Z",
  published: "2026-12-27T23:50:00Z",
  refreshing: false,
  unavailable: null,
  observation_days: 29,
  partial: false,
  forecasts: [
    {
      target: "2026-12-29",
      horizon: 2,
      days_ahead: 1,
      predicted: 50,
      category: 0,
      validated: false,
      lower: null,
      upper: null,
      coverage: null,
      pairs: null,
    },
    {
      target: "2027-01-02",
      horizon: 6,
      days_ahead: 5,
      predicted: 51,
      category: 1,
      validated: false,
      lower: null,
      upper: null,
      coverage: null,
      pairs: null,
    },
  ],
};

test("experimental dates, uncertainty, county search and manual refresh", async ({
  page,
}) => {
  await page.route("**/api/live/counties", (route) =>
    route.fulfill({ json: [county] }),
  );
  await page.route("**/api/live/forecast?**", (route) =>
    route.fulfill({ json: sample }),
  );
  await page.goto("/?view=future");
  await expect(page.locator(".quantity strong")).toHaveText("50");
  await expect(page.locator(".issuance")).toContainText("Dec 28, 2026");
  await expect(page.locator(".issuance")).toContainText("Dec 27, 2026");
  await expect(page.locator(".forecast h2")).toContainText("Dec 29, 2026");
  await expect(page.locator(".badge")).toHaveText("Good");
  const experimentalText = page.getByText(/experimental/i);
  await expect(experimentalText).toHaveCount(0);
  const limitations = page.getByText(/No reliable range is available/);
  await expect(limitations).toBeHidden();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("combobox", { name: "Forecast date" }).click();
  await expect(page.getByRole("listbox")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("option", { selected: true })).toContainText(
    "1 day ahead",
  );
  await page.getByRole("option", { name: /Jan 2, 2027/ }).click();
  await expect(page.locator(".badge")).toHaveText("Moderate");
  await expect(experimentalText).toHaveCount(0);
  await expect(limitations).toBeHidden();
  await expect(page.getByText(/31–69/)).toHaveCount(0);
  await expect(page.locator(".forecast h2")).toContainText("Jan 2, 2027");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(page.locator(".quantity strong")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.body.clientWidth,
      ),
    ).toBe(0);
  }
  const accuracy = page.getByText("Forecast accuracy", { exact: true });
  await accuracy.focus();
  await page.keyboard.press("Enter");
  await expect(limitations).toBeVisible();
  await expect(page.getByRole("link", { name: "Read the 2026 forecast evaluation" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(limitations).toBeHidden();
  await page.getByRole("button", { name: /Baldwin/ }).click();
  await page.getByLabel("County or state").fill("01003");
  await expect(
    page.getByRole("dialog").getByText("Baldwin County, AL"),
  ).toBeVisible();
  await page.getByLabel("County or state").press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const reload = page.waitForResponse("**/api/live/forecast?**");
  await page.getByRole("button", { name: "Reload forecast" }).click();
  await reload;
  await expect(page.getByText("Open-Meteo", { exact: true })).toBeVisible();
});

test("Future rejects archived responses and shows missing grid coverage", async ({
  page,
}) => {
  await page.route("**/api/live/counties", (route) =>
    route.fulfill({ json: [county] }),
  );
  let invalid = true;
  await page.route("**/api/live/forecast?**", (route) =>
    route.fulfill({
      json: invalid
        ? { ...sample, historical: true }
        : { ...sample, forecasts: [], unavailable: "inputs" },
    }),
  );
  await page.goto("/?view=future");
  await expect(
    page.getByText(/AirAhead forecasts are unavailable/),
  ).toBeVisible();
  invalid = false;
  await page.getByText("Retry").click();
  await expect(page.getByText(/Not enough complete days/)).toBeVisible();
  await expect(page.locator(".quantity")).toHaveCount(0);
});

test("live API rejects unsafe inputs and mobile stations", async ({
  request,
}) => {
  for (const query of [
    "geoid=1003",
    "geoid=01003&horizon=31",
    "geoid=01003&horizon=0",
  ]) {
    expect((await request.get("/api/live/forecast?" + query)).status()).toBe(
      422,
    );
  }
  expect((await request.get("/api/live/forecast?geoid=23901")).status()).toBe(
    404,
  );
});

test("Future rejects expired estimates even with a valid source", async ({
  page,
}) => {
  await page.route("**/api/live/counties", (route) =>
    route.fulfill({ json: [county] }),
  );
  await page.route("**/api/live/forecast?**", (route) =>
    route.fulfill({
      json: {
        ...sample,
        expires_at: new Date(Date.now() - 1000).toISOString(),
      },
    }),
  );
  await page.goto("/?view=future");
  await expect(
    page.getByText(/AirAhead forecasts are unavailable/),
  ).toBeVisible();
  await expect(page.locator(".quantity")).toHaveCount(0);
});

test("county retry recovers from a temporary upstream outage", async ({ page }) => {
  await page.route("**/api/live/counties", (route) =>
    route.fulfill({ json: [county] }),
  );
  let requests = 0;
  await page.route("**/api/live/forecast?**", (route) =>
    route.fulfill({
      json: ++requests === 1
        ? { ...sample, unavailable: "stale", forecasts: [] }
        : sample,
    }),
  );
  await page.goto("/?view=future");
  await expect(page.locator(".notice")).toContainText("Recent Open-Meteo data is unavailable");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator(".quantity strong")).toHaveText("50");
  expect(requests).toBe(2);
});

test("real experimental outlook matches a fresh model response", async ({
  page,
  request,
}, info) => {
  test.skip(!process.env.LIVE_SMOKE, "Requires recent observations");
  test.setTimeout(180000);
  await expect
    .poll(
      async () => {
        return (await (await request.get("/api/live/status")).json()).ready;
      },
      { timeout: 150000 },
    )
    .toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  const response = page.waitForResponse("**/api/live/forecast?**");
  await page.goto("/?view=future");
  const outlook = await (await response).json();
  expect(outlook).toMatchObject({
    historical: false,
    experimental: true,
    source: "open_meteo_cams_global",
    method: "lightgbm",
  });
  const first = outlook.forecasts[0];
  expect(first.target > outlook.issue).toBeTruthy();
  await expect(page.locator(".quantity strong")).toHaveText(
    String(first.predicted),
  );
  expect(first).toMatchObject({ validated: false, lower: null, upper: null });
  await expect(page.getByText(/No reliable range is available/)).toBeHidden();
  await page.locator(".toolbar h1 button").click();
  await page.getByLabel("County or state").fill("06037");
  await expect(
    page.getByRole("dialog").getByText(/Los Angeles County/),
  ).toBeVisible();
  await page.getByLabel("County or state").press("Enter");
  await expect(page.locator(".toolbar h1")).toContainText("Los Angeles County");
  await expect(page.locator(".quantity strong")).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/experimental/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Next forecast day" }).click();
  await expect(page.locator(".quantity strong")).toHaveText(
    String(outlook.forecasts[1].predicted),
  );
  await page.screenshot({
    path: info.outputPath("experimental.png"),
    fullPage: true,
  });
});
