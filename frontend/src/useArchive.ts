import { addDays } from "./dates";
import type { Estimate } from "./Experimental";
import { useCallback, useEffect, useState } from "react";

type ArchiveState<T> = { url: string; data?: T; error?: string };

export function useArchive<T>(url: string) {
  const [state, setState] = useState<ArchiveState<T>>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  const experimental = url.startsWith("/api/live/");
  const currentForecast = url.startsWith("/api/live/forecast?");
  useEffect(() => {
    if (!currentForecast) return;
    const interval = window.setInterval(retry, 900_000);
    return () => window.clearInterval(interval);
  }, [currentForecast, retry]);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function load(): Promise<ArchiveState<T>> {
      const response = await fetch(url, { signal, cache: experimental ? "no-store" : "default" });
      if (response.status === 404) {
        return {
          url,
          error: experimental
            ? "No forecast coverage for this county."
            : "No coverage for this county and date.",
        };
      }
      if (!response.ok) throw new Error(response.statusText);
      const data = await response.json();
      const params = new URL(url, window.location.href).searchParams;
      if (
        url.startsWith("/api/live/forecast") &&
        (data.historical !== false ||
          data.experimental !== true ||
          data.source !== "open_meteo_cams_global" ||
          data.method !== "lightgbm" ||
          data.county?.geoid !== params.get("geoid") ||
          !Array.isArray(data.forecasts) ||
          (data.forecasts.length && (!(Date.parse(data.expires_at) > Date.now()) || data.unavailable)) ||
          data.forecasts.some((f: Estimate) =>
            !data.issue || !data.through || f.target <= data.issue || !Number.isInteger(f.horizon) ||
            f.horizon < 1 || f.horizon > 30 ||
            f.validated !== false || f.lower !== null || f.upper !== null ||
            f.coverage !== null || f.pairs !== null ||
            !Number.isInteger(f.days_ahead) || f.days_ahead < 1 ||
            data.through !== addDays(data.issue, -1) ||
            f.target !== addDays(data.through, f.horizon) ||
            f.target !== addDays(data.issue, f.days_ahead) ||
            !Number.isInteger(f.predicted) || f.predicted < 0 ||
            f.category !== [50, 100, 150, 200, 300].filter((n) => f.predicted > n).length
          ))
      ) {
        throw new Error("Unexpected forecast response.");
      }
      if (
        url.startsWith("/api/forecast") &&
        (data.historical !== true ||
          data.method !== "lightgbm" ||
          data.target !== params.get("target") ||
          data.horizon !== Number(params.get("horizon")) ||
          data.county?.geoid !== params.get("geoid") ||
          data.issue !== addDays(data.target, -data.horizon))
      ) {
        throw new Error("Unexpected forecast source.");
      }
      return { url, data };
    }

    setState({ url });
    load()
      .catch(() => ({
        url,
        error: experimental
          ? "AirAhead forecasts are unavailable. Please try again."
          : "The archive is unavailable.",
      }))
      .then((result) => {
        if (!signal.aborted) setState(result);
      });
    return () => controller.abort();
  }, [url, attempt, experimental]);

  return {
    ...(state?.url === url ? state : {}),
    retry,
  };
}
