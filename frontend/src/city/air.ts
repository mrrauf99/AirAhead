import { states } from "../archive";
import places from "../../../backend/cities.json" with { type: "json" };

export type City = Pick<(typeof places)[number], "id" | "name" | "zone">;
export const cities: City[] = places;

export function matches(query: string) {
  const clean = (s: string) => s.replaceAll(",", "").toLowerCase().trim();
  return cities.filter(({ name }) => {
    const terms = clean(name + " " + states[name.slice(-2)]);
    return clean(query)
      .split(/\s+/)
      .every((word) => terms.includes(word));
  });
}

export const pollutants = [
  ["PM2.5", "Fine particles", "µg/m³"],
  ["PM10", "Particles up to 10 µm", "µg/m³"],
  ["O₃", "Ground-level ozone", "µg/m³"],
  ["NO₂", "Nitrogen dioxide", "µg/m³"],
  ["SO₂", "Sulfur dioxide", "µg/m³"],
  ["CO", "Carbon monoxide", "µg/m³"],
] as const;

export type Hour = {
  offset: number;
  at: number;
  day: string;
  time: string;
  zone: string;
  aqi: number | null;
  values: (number | null)[];
};
export type Snapshot = { city: City; updated: number; hours: Hour[] };
export const historyLength = 12;
export const horizon = 72;
export const band = (n: number) =>
  [50, 100, 150, 200, 300].filter((limit) => n > limit).length;

type ProviderHour = {
  at: number;
  aqi: number | null;
  values: (number | null)[];
};

function checkHour(hour: ProviderHour, expected: number) {
  return (
    hour.at === expected &&
    (hour.aqi === null || (Number.isInteger(hour.aqi) && hour.aqi >= 0)) &&
    Array.isArray(hour.values) &&
    hour.values.length === pollutants.length &&
    hour.values.every(
      (value) => value === null || (Number.isFinite(value) && value >= 0),
    )
  );
}

export async function getAirQuality(
  city: City,
  signal?: AbortSignal,
): Promise<Snapshot | null> {
  const response = await fetch(
    "/api/city/air-quality?city=" + encodeURIComponent(city.id),
    {
      signal,
      cache: "no-store",
    },
  );
  if (!response.ok) throw new Error("Hourly air quality is unavailable");
  const data = await response.json();
  if (
    data.source !== "open_meteo_cams_global" ||
    data.city !== city.id ||
    !Number.isSafeInteger(data.updated) ||
    !Number.isSafeInteger(data.reference) ||
    Math.floor(data.updated / 3600) * 3600 !== data.reference ||
    !Array.isArray(data.hours) ||
    data.hours.length !== historyLength + horizon + 1 ||
    !data.hours.every((h: ProviderHour, i: number) =>
      checkHour(h, data.reference + (i - historyLength) * 3600),
    )
  ) {
    throw new Error("Invalid hourly air quality response");
  }
  const readings: ProviderHour[] = data.hours;
  if (readings.every((hour) => hour.aqi === null)) return null;

  const locale = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { ...options, timeZone: city.zone });
  const date = locale({ month: "short", day: "numeric" });
  const clock = locale({ hour: "numeric", timeZoneName: "short" });
  const start = data.reference * 1000;
  const updated = data.updated * 1000;
  const today = date.format(start);
  let next = start + 3600000;
  while (date.format(next) === today) next += 3600000;
  const tomorrow = date.format(next);

  const hours = readings.map((hour, i): Hour => {
    const at = hour.at * 1000;
    const day = date.format(at);
    const parts = clock.formatToParts(at);
    return {
      at,
      offset: i - historyLength,
      day: day === today ? "Today" : day === tomorrow ? "Tomorrow" : day,
      time: parts
        .filter((p) => p.type === "hour" || p.type === "dayPeriod")
        .map((p) => p.value)
        .join(" "),
      zone: parts.find((p) => p.type === "timeZoneName")?.value ?? "",
      aqi: hour.aqi,
      values: hour.values,
    };
  });
  return { city, updated, hours };
}

export function bestWindow(hours: Hour[]) {
  let best:
    | { first: Hour; second: Hour; end: Hour; mean: number; peak: number }
    | undefined;
  let gaps = false;
  for (let i = historyLength + 1; i + 2 <= historyLength + 24; i++) {
    const first = hours[i],
      second = hours[i + 1],
      end = hours[i + 2];
    if (first.aqi === null || second.aqi === null) {
      gaps = true;
      continue;
    }
    const mean = (first.aqi + second.aqi) / 2;
    const peak = Math.max(first.aqi, second.aqi);
    if (!best || mean < best.mean || (mean === best.mean && peak < best.peak))
      best = { first, second, end, mean, peak };
  }
  return { best, gaps };
}
