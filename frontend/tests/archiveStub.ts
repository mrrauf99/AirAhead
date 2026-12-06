import type { Page, Route } from "@playwright/test";
import type { Report } from "../src/archive";
import { addDays } from "../src/dates";

// Recorded 2023 values, so UI tests never run a model on 2021–2025 data.
const readings: Record<string, [number | null, number | null]> = {
  "06037|2023-06-21|1": [83, 100],
  "06037|2023-06-22|1": [86, 90],
  "06037|2023-06-30|1": [100, 87],
  "06037|2023-06-21|7": [71, 100],
  "48167|2023-06-21|1": [null, 55],
  "48167|2023-06-20|1": [61, null],
};
const category = (aqi: number | null) =>
  aqi === null ? null : [50, 100, 150, 200, 300].filter((n) => aqi > n).length;

export function archiveReport(url: string): Report {
  const params = new URL(url).searchParams;
  const geoid = params.get("geoid")!;
  const target = params.get("target")!;
  const horizon = Number(params.get("horizon"));
  const issue = addDays(target, -horizon);
  const [predicted, observed] = readings[`${geoid}|${target}|${horizon}`] ?? [83, 100];
  return {
    historical: true,
    retrospective: true,
    method: "lightgbm",
    model_version: "browser-fixture",
    county: { geoid, name: geoid, state: "US" },
    issue,
    target,
    horizon,
    split: horizon === 1 ? "validation" : "test",
    unavailable: predicted === null ? "missing_issue" : null,
    predicted,
    observed,
    category: category(predicted),
    observed_category: category(observed),
    absolute_error:
      predicted !== null && observed !== null ? Math.abs(predicted - observed) : null,
    test_errors: null,
    history: Array.from({ length: 30 }, (_, index) => ({
      date: addDays(issue, index - 29),
      aqi: geoid === "48167" && index === 26 ? null : 60 + (index % 9) * 4,
    })),
  };
}

// The county lookup is real. It reads no model.
export async function fulfillArchive(route: Route) {
  const report = archiveReport(route.request().url());
  const list = new URL(`/api/counties?target=${report.target}`, route.request().url());
  const lookup = await fetch(list);
  const counties: Report["county"][] = await lookup.json();
  const county = counties.find(({ geoid }) => geoid === report.county.geoid);
  await route.fulfill({ json: { ...report, county: county ?? report.county } });
}

export const stubArchive = (page: Page) =>
  page.route("**/api/forecast?**", fulfillArchive);
