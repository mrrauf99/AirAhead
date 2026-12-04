import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MapPin,
  Search,
  X,
  RotateCcw,
  CloudOff,
} from "lucide-react";
import {
  band,
  cities,
  getAirQuality,
  historyLength,
  horizon,
  matches,
  type City,
  type Hour,
  type Snapshot,
} from "./air";
import { Category } from "../Category";
import { Details, About, verdict } from "./Guidance";
import { BestTime, Trend } from "./Trend";
import "./city.css";

function read(key: string) {
  try {
    return localStorage.getItem("air-" + key);
  } catch {
    return null;
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem("air-" + key, value);
  } catch {
    /* Private storage may be disabled. */
  }
}

function CitySearch({ onSelect }: { onSelect: (city: City) => void }) {
  const [query, setQuery] = useState("");
  const [open, expand] = useState(false);
  const [index, highlight] = useState(0);
  const results = matches(query);
  const input = useRef<HTMLInputElement>(null);
  function close() {
    expand(false);
    setQuery("");
    highlight(0);
  }
  function choose(city: City) {
    onSelect(city);
    close();
    input.current?.blur();
    document.getElementById("city-heading")?.focus({ preventScroll: true });
  }
  return (
    <div
      className="city-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <Search size={19} />
      <input
        type="text"
        ref={input}
        placeholder="Search city or state"
        role="combobox"
        aria-label="Search city or state"
        aria-expanded={open}
        aria-controls="city-results"
        aria-autocomplete="list"
        autoComplete="off"
        value={query}
        aria-activedescendant={
          open && results.length ? "place" + index : undefined
        }
        onFocus={() => expand(true)}
        onClick={() => expand(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          expand(true);
          highlight(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Enter" && open && results[index])
            choose(results[index]);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            expand(true);
            if (!results.length) return;
            const next = open
              ? (index + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                results.length
              : 0;
            highlight(next);
            document
              .getElementById("place" + next)
              ?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      {open && (
        <button aria-label="Close search" onClick={close}>
          <X size={17} />
        </button>
      )}
      <div className="city-options" hidden={!open}>
        <div id="city-results" role="listbox" aria-label="Available cities">
          {results.map((city, i) => (
            <div
              key={city.name}
              id={"place" + i}
              role="option"
              aria-selected={index === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(city)}
            >
              <MapPin size={16} />
              {city.name}
            </div>
          ))}
        </div>
        {!results.length && (
          <p role="status">No matching city. Try Los Angeles or Chicago.</p>
        )}
      </div>
    </div>
  );
}

function Timeline({
  hours,
  hour,
  select,
  current,
}: {
  hours: Hour[];
  hour: Hour;
  select: (offset: number) => void;
  current: Hour;
}) {
  const segments = hours.slice(historyLength).map(({ aqi }, i, series) => {
    const color = aqi === null ? "transparent" : "var(--band" + band(aqi) + ")";
    return (
      color +
      " " +
      (100 * i) / series.length +
      "% " +
      (100 * (i + 1)) / series.length +
      "%"
    );
  });
  const progress = (hour.offset / horizon) * 100;
  const urgent = current.aqi !== null && current.aqi >= 301;
  return (
    <div className="city-timeline" data-urgent={urgent}>
      <button
        aria-label="Previous hour"
        disabled={!hour.offset}
        onClick={() => select(hour.offset - 1)}
      >
        <ChevronLeft />
      </button>
      <div className="city-track">
        {hour.offset > 0 && (
          <div className="city-compare">
            Now · {current.aqi} US AQI
            {urgent && current.aqi !== null && <Category index={band(current.aqi)} />}
          </div>
        )}
        <input
          type="range"
          aria-label="Forecast hour"
          min={0}
          max={horizon}
          step={1}
          aria-valuetext={
            (hour.offset ? "Forecast " : "Now ") +
            hour.day +
            " " +
            hour.time +
            " " +
            hour.zone +
            (hour.aqi == null ? ", no reading" : ", AQI " + hour.aqi)
          }
          style={{
            backgroundImage:
              "linear-gradient(to right," + segments.join(",") + ")",
          }}
          value={hour.offset}
          onChange={(e) => select(e.currentTarget.valueAsNumber)}
        />
        <output
          aria-hidden
          style={{ left: "clamp(48px," + progress + "%,100% - 48px)" }}
        >
          {hour.offset ? hour.day : "Now"} · {hour.time}
        </output>
        <div className="city-ticks" aria-hidden>
          {[0, 12, 24, 36, 48, 60, 72].map((n) => (
            <span key={n}>{n ? "+" + n + "h" : "Now"}</span>
          ))}
        </div>
      </div>
      <button
        aria-label="Next hour"
        disabled={hour.offset === horizon}
        onClick={() => select(hour.offset + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}

type Result = { snapshot: Snapshot; outdated: boolean } | "loading" | "error" | "empty";
const saved = new Map<string, Snapshot>();

export default function CityPage({ dark }: { dark: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [city, setCity] = useState(
    () => cities.find((c) => c.name === read("city")) ?? cities[0],
  );
  const [online, setOnline] = useState(navigator.onLine);
  const [retryOffline, setRetryOffline] = useState(false);
  const [result, setResult] = useState<Result>("loading");
  const [request, refresh] = useState(0);
  const [now, tick] = useState(Date.now);
  const [offset, select] = useState(0);
  const active =
    typeof result === "object" && result.snapshot.city === city ? result : null;
  const data = active?.snapshot ?? null;
  const age = data && Math.max(0, Math.floor((now - data.updated) / 60000));
  const current = data?.hours[historyLength];
  const stale =
    !online || active?.outdated || (current !== undefined && now >= current.at + 3600000);
  const hour = data?.hours[historyLength + (stale ? 0 : offset)];
  function choose(next: City) {
    setRetryOffline(false);
    setCity(next);
    setResult("loading");
    remember("city", next.name);
    refresh((v) => v + 1);
    select(0);
  }
  useEffect(() => {
    document.title = city.name + " · Modeled hourly AQI · AirAhead";
    const connect = () => setOnline(navigator.onLine);
    const timer = setInterval(() => tick(Date.now()), 30000);
    window.addEventListener("online", connect);
    window.addEventListener("offline", connect);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", connect);
      window.removeEventListener("offline", connect);
    };
  }, [city]);
  useEffect(() => {
    const controller = new AbortController();
    function restoreLastEstimate(fallback: "empty" | "error") {
      const snapshot = saved.get(city.name);
      setResult(snapshot ? { snapshot, outdated: true } : fallback);
    }
    if (!online) {
      restoreLastEstimate("empty");
      return;
    }
    getAirQuality(city, controller.signal)
      .then((snapshot) => {
        if (controller.signal.aborted) return;
        tick(Date.now());
        if (!snapshot) {
          restoreLastEstimate("empty");
          return;
        }
        saved.set(city.name, snapshot);
        select(0);
        setResult({ snapshot, outdated: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) restoreLastEstimate("error");
      });
    return () => {
      controller.abort();
    };
  }, [city, online, request]);

  useEffect(() => {
    if (!data || !current || !online || active?.outdated) return;
    const next = Math.min(data.updated + 900000, current.at + 3600000);
    const timer = window.setTimeout(
      () => refresh((n) => n + 1),
      Math.max(1000, next + 1000 - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [data, current, online, active?.outdated]);

  const jump = (n: number) => {
    select(n);
    document
      .querySelector<HTMLInputElement>(".city-track input")
      ?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: "start" });
  };
  return (
    <div className="city" ref={root} data-theme={dark ? "dark" : "light"}>
      <div className="city-hero">
        <div className="city-wrap city-copy">
          <CitySearch onSelect={choose} />
          <div className="city-status">
            <span>Modeled hourly AQI</span>
            {!online ? (
              <>
                <CloudOff size={16} /> Offline
              </>
            ) : (
              age !== null && <>Retrieved {age} min ago</>
            )}
          </div>
          <h1 id="city-heading" tabIndex={-1}>
            <MapPin aria-hidden />
            {city.name}
          </h1>
          {data && current && hour ? (
            <>
              <div className="city-time">
                <Clock3 size={16} />
                {stale
                  ? "Last estimate · " +
                    new Date(hour.at).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: city.zone,
                      timeZoneName: "short",
                    })
                  : (offset ? "Forecast · " + hour.day : "Now") +
                    " · " +
                    hour.time +
                    " " +
                    hour.zone}
                {offset > 0 && !stale && (
                  <button onClick={() => select(0)}>
                    <RotateCcw size={14} /> Back to now
                  </button>
                )}
              </div>
              <div aria-live="polite" aria-atomic="true">
                <span className="sr-only">
                  Modeled hourly AQI. {city.name}.{" "}
                  {stale ? "Last estimate" : offset ? "Forecast" : "Now"}.{" "}
                  {hour.day} {hour.time} {hour.zone}.
                </span>
                <div className="city-value" key={hour.aqi}>
                  <strong>{hour.aqi ?? "—"}</strong>
                  <span>US AQI</span>
                  {hour.aqi !== null && (
                    <Category index={band(hour.aqi)} className="category-large" />
                  )}
                </div>
                <p className="city-verdict" key={verdict(hour)}>
                  {stale
                    ? "Current conditions are unavailable. Showing the last available estimate."
                    : verdict(hour)}
                </p>
              </div>
              <div className="city-links">
                {!stale && hour.aqi !== null && (
                  <a href="#advice">
                    Activity advice <ArrowDown size={15} />
                  </a>
                )}
                {stale && online && (
                  <button onClick={() => choose(city)}>Refresh</button>
                )}
              </div>
            </>
          ) : (
            <div
              role="status"
              className="city-empty"
              aria-busy={result === "loading"}
            >
              <div>
                {!online
                  ? retryOffline
                    ? "Still offline. We’ll retry when you reconnect."
                    : "Offline. No saved data for this city."
                  : result === "loading"
                    ? "Loading hourly air quality…"
                    : result === "error"
                      ? "Hourly air quality is temporarily unavailable."
                      : "No hourly AQI estimates for this city."}
              </div>
              {(!online || result === "error") && (
                <button
                  onClick={() => {
                    if (!navigator.onLine) {
                      setRetryOffline(true);
                      return;
                    }
                    setOnline(true);
                    choose(city);
                  }}
                >
                  Retry
                </button>
              )}
              {result !== "loading" && (
                <button
                  onClick={() =>
                    root.current
                      ?.querySelector<HTMLInputElement>(".city-search input")
                      ?.focus()
                  }
                >
                  Change city
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="city-wrap">
        {data && hour && current && !stale && (
          <>
            <section className="hourly-panel">
              <h2>Hourly forecast</h2>
              <Timeline
                hours={data.hours}
                hour={hour}
                current={current}
                select={select}
              />
            </section>
            <BestTime hours={data.hours} select={jump} />
            <Trend hours={data.hours} selected={hour} select={jump} />
            <Details hour={hour} />
          </>
        )}
        <About />
      </div>
    </div>
  );
}
