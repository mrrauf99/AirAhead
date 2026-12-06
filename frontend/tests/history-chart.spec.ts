import { expect, test } from "@playwright/test";
import type { Report } from "../src/archive";
import { addDays } from "../src/dates";

test("historical browser dates and observations match the real archive API", async ({ page }) => {
  // Stub the default 2023 selection so the model runs only for the 2020 target.
  const target = "2020-06-21";
  await page.route("**/api/forecast?**", (route) =>
    new URL(route.request().url()).searchParams.get("target") === target
      ? route.continue()
      : route.fulfill({ status: 404 }),
  );
  await page.goto("/?view=historical");
  await page.getByRole("button", { name: /Target date/ }).click();
  await page.getByRole("combobox", { name: "Year", exact: true }).click();
  await page.getByRole("option", { name: "2020", exact: true }).click();
  const response = page.waitForResponse("**/api/forecast?geoid=06037&horizon=1&target=" + target);
  await page.getByRole("button", { name: /June 21/ }).click();
  const archived = await response;
  expect(archived.ok()).toBeTruthy();
  const data: Report = await archived.json();
  expect(data).toMatchObject({
    historical: true,
    retrospective: true,
    issue: "2020-06-20",
    target,
    split: "training",
  });
  expect(data.predicted).not.toBeNull();
  expect(data.observed).not.toBeNull();
  const previous = await page.request.get("/api/forecast?geoid=06037&horizon=1&target=2020-06-20");
  expect(previous.ok()).toBeTruthy();
  expect(data.predicted_history?.at(-1)).toEqual({
    date: "2020-06-20",
    aqi: (await previous.json()).predicted,
  });
  await expect(page.getByText("Historical archive", { exact: true })).toBeVisible();
  await expect(page.locator(".issuance")).toContainText("Jun 20, 2020");
  await expect(page.locator(".forecast h2")).toContainText("Jun 21, 2020");
  await expect(page.locator(".quantity strong")).toHaveText(String(data.predicted));
  await expect(page.locator(".forecast .observed b")).toHaveText(String(data.observed));
});

test("observed and predicted lines share dated axes and preserve gaps", async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/forecast?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const target = params.get("target")!;
    const horizon = Number(params.get("horizon"));
    const issue = addDays(target, -horizon);
    const observed = target === "2023-06-22" ? null : 100;
    const predicted = target === "2023-06-23" ? null : 83;
    const report: Report = {
      historical: true,
      retrospective: true,
      method: "lightgbm",
      model_version: "browser-fixture",
      county: { geoid: "06037", name: "Los Angeles County", state: "CA" },
      issue,
      target,
      horizon,
      split: "validation",
      unavailable: predicted === null ? "missing_issue" : null,
      predicted,
      observed,
      category: predicted === null ? null : 1,
      observed_category: observed === null ? null : 1,
      absolute_error: predicted !== null && observed !== null ? 17 : null,
      test_errors: null,
      history: Array.from({ length: 30 }, (_, index) => ({
        date: addDays(issue, index - 29),
        aqi: index === 26 ? null : 60 + (index % 9) * 4,
      })),
      predicted_history: Array.from({ length: 29 + horizon }, (_, index) => ({
        date: addDays(issue, index - 29),
        aqi: index === 27 ? null : 50 + (index % 7) * 3,
      })),
    };
    return route.fulfill({ json: report });
  });
  await page.goto("/?view=historical");
  const chart = page.locator(".history");
  await chart.getByRole("button", { name: "7D" }).click();
  const comparison = chart.getByRole("group", {
    name: "Comparison for Jun 21, 2023",
  });
  await expect(comparison).toContainText("Observed 100 AQI");
  await expect(comparison).toContainText("Predicted 83 AQI");
  const observedLine = chart.locator(".observedLine");
  const predictedLine = chart.locator(".predictedLine");
  await expect(observedLine).toHaveAttribute("d", /M.*L.*M.*L/);
  await expect(predictedLine).toHaveAttribute("d", /M.*L.*M.*L/);
  await expect(chart.locator("svg circle, svg rect, svg [stroke-dasharray]")).toHaveCount(0);
  await expect(chart).toContainText("Gaps indicate missing observations.");
  const plot = chart.getByRole("img");
  await plot.focus();
  await expect(chart.getByRole("status")).toContainText("Observed 100 AQI");
  await expect(chart.getByRole("status")).toContainText("Predicted 83 AQI");
  await plot.press("ArrowLeft");
  await expect(chart.locator("output")).toContainText("Jun 20");
  await expect(chart.locator("output")).toContainText("Predicted 53 AQI");
  await plot.press("Escape");
  await expect(chart.locator("output")).toHaveCount(0);
  await plot.evaluate((element: SVGSVGElement) => element.blur());
  await chart.screenshot({ path: info.outputPath("comparison.png") });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await chart.getByRole("button", { name: "30D" }).click();
  await expect(chart.locator(".period")).toContainText(/May 22 .* Jun 20/);
  await chart.screenshot({ path: info.outputPath("comparison-desktop.png") });
  await expect(observedLine).toHaveCSS("stroke", "rgb(9, 109, 105)");
  await expect(predictedLine).toHaveCSS("stroke", "rgb(172, 75, 9)");
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await expect(observedLine).toHaveCSS("stroke", "rgb(146, 228, 207)");
  await expect(predictedLine).toHaveCSS("stroke", "rgb(255, 173, 102)");
  await chart.screenshot({ path: info.outputPath("comparison-dark.png") });

  const next = page.getByRole("button", { name: "Next target date" });
  await next.click();
  await expect(
    chart.getByRole("group", { name: "Comparison for Jun 22, 2023" }),
  ).toContainText("Observed Unavailable");
  const lastX = async (line: typeof observedLine) =>
    line.evaluate((path: SVGPathElement) => path.getPointAtLength(path.getTotalLength()).x);
  expect(await lastX(observedLine)).toBeLessThan(await lastX(predictedLine));
  await next.click();
  await expect(
    chart.getByRole("group", { name: "Comparison for Jun 23, 2023" }),
  ).toContainText("Predicted Unavailable");
  expect(await lastX(predictedLine)).toBeLessThan(await lastX(observedLine));

  await page.getByRole("combobox", { name: "Forecast horizon" }).click();
  await page.getByRole("option", { name: "7 days", exact: true }).click();
  await expect(chart.locator(".period")).toContainText(/Jun 16/);
  await plot.focus();
  await plot.press("ArrowLeft");
  await expect(chart.locator("output")).toContainText("Jun 22");
  await expect(chart.locator("output")).toContainText("Observed Unavailable");
});
