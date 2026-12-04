import { useState } from "react";
import { ArrowRight, ChevronDown, Clock3 } from "lucide-react";
import { bestWindow, band, historyLength, type Hour } from "./air";
import { Category } from "../Category";

type Props = { hours: Hour[]; select: (offset: number) => void };

export function BestTime({ hours, select }: Props) {
  const { best, gaps } = bestWindow(hours);
  if (!best)
    return (
      <p className="city-window">
        No complete two-hour AQI window is available.
      </p>
    );
  const { first, second, end, peak } = best;
  const a = first.aqi!,
    b = second.aqi!;
  return (
    <section className="city-window">
      <div className="city-sun">
        <Clock3 size={30} />
      </div>
      <div>
        <h2>
          {gaps ? "Lowest available forecast AQI" : "Lowest forecast AQI"}
        </h2>
        <span>Next 24 hours</span>
      </div>
      <div className="window-range">
        <strong>
          {first.day}, {first.time}–{end.time}
        </strong>
        <div>
          {band(a) === band(b) ? (
            <>
              <span title="First hour, then second hour">
                {a} → {b} AQI
              </span>{" "}
              <Category index={band(a)} />
            </>
          ) : (
            <>
              {a} <Category index={band(a)} /> {b} <Category index={band(b)} />
            </>
          )}
        </div>
        {peak > 100 && (
          <p>
            {peak > 300
              ? "Avoid physical activity outdoors."
              : "Air quality still poses a risk."}
          </p>
        )}
      </div>
      <button onClick={() => select(first.offset)}>
        Preview {first.time} <ArrowRight size={17} />
      </button>
    </section>
  );
}

export function Trend({ hours, selected, select }: Props & { selected: Hour }) {
  const [hover, setHover] = useState<number | null>(null);
  const { best } = bestWindow(hours);
  const maximum = Math.max(...hours.map((h) => h.aqi ?? 0));
  const interval = Math.max(10, Math.ceil(maximum / 20) * 5);
  const x = (i: number) => (i * 100) / (hours.length - 1);
  const y = (value: number) => 100 - (value * 25) / interval;
  const current = hours[hover ?? selected.offset + historyLength];
  function line(start: number, end: number) {
    let path = "";
    for (let i = start; i <= end; i++) {
      const n = hours[i].aqi;
      if (n === null) continue;
      const prev = hours[i - 1]?.aqi;
      if (prev == null || i === start) path += " M";
      else
        path +=
          " C" +
          x(i - 0.65) +
          "," +
          y(prev) +
          " " +
          x(i - 0.35) +
          "," +
          y(n) +
          " ";
      path += x(i) + "," + y(n);
    }
    return path;
  }
  const index = current.offset + historyLength;
  return (
    <section className="city-trend">
      <div className="trend-title">
        <h2>
          72-hour forecast <small>Modeled US AQI</small>
        </h2>
        <div>
          <span>Recent estimates</span>
          <span>Predicted</span>
        </div>
        <a href="#about-city">How reliable is this?</a>
      </div>
      <div
        className="city-plot"
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const box = e.currentTarget.getBoundingClientRect();
          setHover(
            Math.max(
              0,
              Math.min(
                hours.length - 1,
                Math.round(
                  ((e.clientX - box.left) / box.width) * (hours.length - 1),
                ),
              ),
            ),
          );
        }}
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className="y-axis" style={{ bottom: n * 25 + "%" }}>
            <span>{n * interval}</span>
          </div>
        ))}
        {[0, 12, 24, 36, 48, 60, 72, 84].map((i) => (
          <span
            key={i}
            className={"x-axis tick" + i}
            style={{ left: x(i) + "%" }}
          >
            {i === 0 ? "−12h" : i === 12 ? "Now" : "+" + (i - 12) + "h"}
          </span>
        ))}
        {best && (
          <div
            className="plot-window"
            style={{
              left: x(historyLength + best.first.offset) + "%",
              width: x(2) + "%",
            }}
          >
            <span>Lowest forecast AQI</span>
          </div>
        )}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label="US AQI trend. Recent estimates end at Now. Predictions cover the next 72 hours. Values in the hourly readings below."
        >
          <path d={line(0, historyLength)} vectorEffect="non-scaling-stroke" />
          <path
            d={line(historyLength, hours.length - 1)}
            vectorEffect="non-scaling-stroke"
            strokeDasharray="6 6"
          />
        </svg>
        <i className="plot-now" style={{ left: x(historyLength) + "%" }} />
        <i className="plot-cursor" style={{ left: x(index) + "%" }}>
          {current.aqi !== null && <b style={{ top: y(current.aqi) + "%" }} />}
        </i>
        {hover !== null && (
          <span
            className="plot-tip"
            style={{ left: "clamp(82px, " + x(index) + "%, 100% - 82px)" }}
          >
            {current.offset < 0 ? "Recent estimates" : current.day} ·{" "}
            {current.time}
            <br />
            {current.aqi ?? "Unavailable"} {current.aqi !== null && "US AQI"}
          </span>
        )}
      </div>
      <details>
        <summary>
          Hourly readings <ChevronDown aria-hidden size={18} />
        </summary>
        <div
          className="city-scroll"
          tabIndex={0}
          role="region"
          aria-label="Hourly AQI"
        >
          <table>
            <thead>
              <tr>
                <th>Local time</th>
                <th>US AQI</th>
                <th>Category</th>
              </tr>
            </thead>
            <tbody>
              {hours.map((hour) => (
                <tr key={hour.at}>
                  <th scope="row">
                    {hour.offset === 0 ? "Now" : hour.day} · {hour.time}{" "}
                    {hour.zone}
                    <small>
                      {hour.offset > 0 ? "Predicted" : "Recent estimates"}
                    </small>
                  </th>
                  <td>{hour.aqi ?? "—"}</td>
                  <td>
                    {hour.aqi === null ? (
                      "Unavailable"
                    ) : (
                      <Category index={band(hour.aqi)} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {selected.offset > 0 && (
        <button onClick={() => select(0)}>Back to now</button>
      )}
    </section>
  );
}
