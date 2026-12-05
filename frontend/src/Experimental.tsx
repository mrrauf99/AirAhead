import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import Dropdown from "./Dropdown";
import { categories, type County } from "./archive";
import { formatDate, formatMonthDay, formatWeekday } from "./dates";
import { useArchive } from "./useArchive";
import { Category } from "./Category";
import CountySearch from "./CountySearch";
import Dialog from "./Dialog";

import { ForecastScale, Guidance } from "./Forecast";

export type Estimate = {
  target: string;
  horizon: number;
  days_ahead: number;
  predicted: number;
  category: number;
  validated: false;
  lower: null;
  upper: null;
  coverage: null;
  pairs: null;
};

type Outlook = {
  issue: string | null;
  expires_at: string;
  offset: number | null;
  partial: boolean;
  observation_days: number | null;
  through: string | null;
  checked: string | null;
  published: string | null;
  refreshing: boolean;
  delayed: boolean;
  unavailable: "loading" | "stale" | "inputs" | "horizon" | "model" | null;
  forecasts: Estimate[];
};

const messages = {
  loading: "Loading modeled AQI history...",
  stale: "Recent Open-Meteo data is unavailable. Try again later.",
  inputs: "Not enough complete days of modeled AQI history for this location.",
  horizon: "No future target is available at this lead.",
  model: "The forecast model is unavailable. Try again later.",
};

function timestamp(value: string) {
  return (
    new Date(value).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }) + " UTC"
  );
}

export default function Experimental({
  county,
  onSelect,
}: {
  county?: County;
  onSelect: (county: County) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const places = useArchive<County[]>(county ? "" : "/api/live/counties");
  const place =
    county ?? places.data?.find((p) => p.geoid === "06037") ?? places.data?.[0];
  const { data, error, retry } = useArchive<Outlook>(
    place ? "/api/live/forecast?geoid=" + place.geoid : "",
  );
  const day =
    data?.forecasts.find((f) => f.target === selected) ?? data?.forecasts[0];
  const dayIndex = day && data ? data.forecasts.indexOf(day) : -1;
  useEffect(() => {
    const list = strip.current;
    const current = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (list && current) {
      list.scrollLeft =
        current.offsetLeft -
        Math.floor((list.clientWidth - 2) / (current.offsetWidth + 6) / 2) *
          (current.offsetWidth + 6) -
        4;
    }
  }, [day]);
  useEffect(() => {
    if (!day || !data) return;
    const timer = window.setTimeout(
      retry,
      Math.max(0, Date.parse(data.expires_at) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [day, data, retry]);

  return (
    <>
      <div className="panorama relative isolate overflow-hidden bg-sky">
        <div className="wrap relative">
          <div className="toolbar flex flex-col items-start">
            <p className="font-bold">County forecast</p>
            <h1>
              <button onClick={() => setOpen(true)} aria-haspopup="dialog">
                {place ? place.name + ", " + place.state : "Choose a county"}
                <ChevronDown size={22} />
              </button>
            </h1>
            {day && data && (
              <div className="dateRow">
                <Dropdown
                  className="futureDate"
                  label="Forecast date"
                  icon={<CalendarDays size={20} />}
                  value={day.target}
                  onChange={setSelected}
                  options={data.forecasts.map((f) => ({
                    value: f.target,
                    label: formatDate(f.target),
                    detail: `${f.days_ahead} ${f.days_ahead === 1 ? "day" : "days"} ahead`,
                  }))}
                />
              </div>
            )}
            {data && !day && (
              <button className="areaButton" onClick={() => setOpen(true)}>
                Find another county
              </button>
            )}
            {day && data?.issue && (
              <div className="issuance">
                Issued {formatDate(data.issue)} · Local standard time (UTC
                {data.offset})
                {data.through && (
                  <div>Modeled history through {formatDate(data.through)}</div>
                )}
              </div>
            )}
          </div>
          <section className="forecast" aria-live="polite">
            {day ? (
              <>
                <h2>Estimated AQI for {formatDate(day.target)}</h2>
                <div className="reading flex flex-wrap items-center">
                  <div className="quantity flex items-baseline">
                    <strong>{day.predicted}</strong> US AQI
                  </div>
                  <Category
                    index={day.category}
                    className="category-large badge"
                  />
                </div>
                <ForecastScale report={day} />
              </>
            ) : (
              <div className="notice">
                {places.error ||
                  error ||
                  (data?.unavailable
                    ? messages[data.unavailable]
                    : places.data?.length === 0
                      ? "County search is unavailable."
                      : "Loading AQI history…")}
                {(error || places.error || data?.unavailable === "stale") && (
                  <button onClick={places.error ? places.retry : retry}>Retry</button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
      <div className="wrap relative">
        {day && data && (
          <section className="daily panel">
            <div className="daily-heading">
              <h2>Daily forecast</h2>
              <button
                aria-label="Previous forecast day"
                disabled={dayIndex === 0}
                onClick={() => setSelected(data.forecasts[dayIndex - 1].target)}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                aria-label="Next forecast day"
                disabled={dayIndex === data.forecasts.length - 1}
                onClick={() => setSelected(data.forecasts[dayIndex + 1].target)}
              >
                <ChevronRight size={20} />
              </button>
            </div>
            <div ref={strip} role="group" aria-label="Daily AQI estimates">
              {data.forecasts.map((f) => (
                <button
                  key={f.target}
                  aria-pressed={day.target === f.target}
                  onClick={() => setSelected(f.target)}
                  aria-label={`${formatWeekday(f.target)} ${formatMonthDay(f.target)} ${f.predicted} AQI, ${categories[f.category][0]}`}
                >
                  {formatWeekday(f.target)}{" "}
                  <span>{formatMonthDay(f.target)}</span>
                  <i style={{ background: "var(--band" + f.category + ")" }} />{" "}
                  <b>{f.predicted}</b>
                </button>
              ))}
            </div>
          </section>
        )}
        <div className={day ? "details grid gap-6" : undefined}>
          <section className="panel liveNotes">
            <h2>About this estimate</h2>
            {day && data && (
              <p>
                AirAhead uses LightGBM to predict AQI {day.horizon} days after
                the last input. Modeled data covered {data.observation_days} of
                the last 30 days.
              </p>
            )}
            <p>
              We use the highest hourly US AQI each day at one grid point from{" "}
              <a href="https://open-meteo.com/en/docs/air-quality-api">
                Open-Meteo
              </a>{" "}
              and{" "}
              <a href="https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts">
                Copernicus CAMS Global
              </a>
              .
            </p>
            {data?.checked && <p>Data retrieved {timestamp(data.checked)}</p>}
            <details className="forecast-limitations">
              <summary>
                Forecast accuracy
                <ChevronDown aria-hidden size={18} />
              </summary>
              <p>
                No reliable range is available. Local conditions can vary
                across the county. Check official alerts for health decisions.
              </p>
              <p>
                <Link to="/methodology">Read the 2026 forecast evaluation</Link>
              </p>
            </details>
            <div className="dateRow">
              <button className="areaButton" onClick={retry} disabled={!data}>
                <RefreshCw size={16} /> Reload forecast
              </button>
            </div>
          </section>
          {day && <Guidance category={day.category} />}
        </div>
      </div>
      {open && (
        <Dialog title="Choose county" onClose={() => setOpen(false)}>
          <CountySearch
            selectedGeoid={place?.geoid ?? ""}
            onSelect={(c) => {
              onSelect(c);
              setSelected("");
              setOpen(false);
            }}
          />
        </Dialog>
      )}
    </>
  );
}
