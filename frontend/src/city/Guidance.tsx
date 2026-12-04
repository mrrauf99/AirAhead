import { useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { categories, guides } from "../archive";
import { Category } from "../Category";
import { band, pollutants, type Hour } from "./air";

export function verdict(hour: Hour) {
  return hour.aqi === null
    ? "No AQI estimate for this hour."
    : categories[band(hour.aqi)][1];
}

const audiences = ["Everyone", "Sensitive groups"];

export function Details({ hour }: { hour: Hour }) {
  const [tab, select] = useState(0);
  const tabs = useRef<HTMLDivElement>(null);
  const when = hour.offset ? hour.day + ", " + hour.time : "Now";
  return (
    <div className="city-columns">
      <section>
        <h2>
          Pollutants <small>{when}</small>
        </h2>
        <dl>
          {pollutants.map(([key, explanation, unit], i) => (
            <div key={key}>
              <dt>
                <strong>{key}</strong> {explanation}
              </dt>
              <dd>
                {hour.values[i] == null ? (
                  "Unavailable"
                ) : (
                  <>
                    {new Intl.NumberFormat("en-US", {
                      maximumFractionDigits: 2,
                    }).format(hour.values[i]!)}{" "}
                    <span>{unit}</span>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section id="advice" tabIndex={-1}>
        <h2>
          Activity advice <small>Modeled AQI · {when}</small>
        </h2>
        <div role="tablist" ref={tabs} aria-label="Advice for">
          {audiences.map((label, i) => (
            <button
              key={label}
              role="tab"
              id={"group" + i}
              aria-controls="guidance"
              aria-selected={tab === i}
              tabIndex={tab === i ? 0 : -1}
              onClick={() => select(i)}
              onKeyDown={(e) => {
                const count = audiences.length;
                const keys: Record<string, number> = {
                  ArrowRight: (i + 1) % count,
                  ArrowLeft: (i + count - 1) % count,
                  Home: 0,
                  End: count - 1,
                };
                const next = keys[e.key];
                if (next === undefined) return;
                e.preventDefault();
                select(next);
                tabs.current?.querySelectorAll("button")[next].focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="guidance"
          aria-labelledby={"group" + tab}
          tabIndex={0}
        >
          {hour.aqi === null ? (
            <p>No advice available for this hour.</p>
          ) : (
            <>
              <Category index={band(hour.aqi)} />
              <h3>General guidance</h3>
              <p>{categories[band(hour.aqi)][tab + 1]}</p>
            </>
          )}
        </div>
        <a href={guides}>
          Official activity guides <ArrowUpRight size={16} />
        </a>
      </section>
    </div>
  );
}

export function About() {
  return (
    <section id="about-city" tabIndex={-1}>
      <h2>About the forecast</h2>
      <p>
        Hourly AQI and pollutant estimates come from{" "}
        <a href="https://open-meteo.com/en/docs/air-quality-api">Open-Meteo</a>{" "}
        and{" "}
        <a href="https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts">
          Copernicus CAMS Global
        </a>
        . Each estimate represents a grid cell near the selected city. Check
        local air quality alerts before making outdoor plans.
      </p>
    </section>
  );
}
