import { useLayoutEffect, useRef, useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import type { Report } from "./archive";
import { addDays, formatDate, formatDateRange, formatMonthDay } from "./dates";

function aqiLabel(value: number | null) {
  return value === null ? "Unavailable" : `${value} AQI`;
}

function linePath(
  values: (number | null)[],
  x: (index: number) => number,
  y: (aqi: number) => number,
) {
  return values
    .map((value, index) => {
      if (value === null) return "";
      const command = values[index - 1] == null ? "M" : "L";
      return `${command}${x(index)} ${y(value)}`;
    })
    .join(" ");
}

export default function History({
  report,
  days,
  onDaysChange,
}: {
  report: Report;
  days: number;
  onDaysChange: (days: number) => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(plot.current!);
    return () => observer.disconnect();
  }, []);
  const { history, issue, target, horizon, observed, predicted } = report;
  const observations = history.slice(-days);
  const dates = [
    ...observations.map((reading) => reading.date),
    ...Array.from({ length: horizon - 1 }, (_, i) => addDays(issue, i + 1)),
    target,
  ];
  const targetIndex = dates.length - 1;
  const pastPredictions = new Map(
    report.predicted_history?.map(({ date, aqi }) => [date, aqi]),
  );
  const observedValues = dates.map((_, i) =>
    i === targetIndex ? observed : (observations[i]?.aqi ?? null),
  );
  const predictedValues = dates.map((date, i) =>
    i === targetIndex ? predicted : (pastPredictions.get(date) ?? null),
  );
  const max = Math.max(
    ...observedValues.map((v) => v ?? 0),
    ...predictedValues.map((v) => v ?? 0),
  );
  const step = Math.max(10, Math.ceil(max / 40) * 10);
  const left = 36;
  const right = width - 31;
  const h = width < 400 ? 108 : 150;
  const dx = Math.max(1, right - left) / Math.max(1, targetIndex);
  const xs = (i: number) => left + i * dx,
    ys = (v: number) => 10 + h - (v * h) / (step * 4);
  const ticks = Math.min(dates.length, width < 340 ? 3 : width < 540 ? 5 : 8);
  const positions = Array.from({ length: ticks }, (_, i) =>
    Math.round((i * targetIndex) / Math.max(1, ticks - 1)),
  );
  const start = observations[0]?.date;
  const hasObservations = observations.some(({ aqi }) => aqi !== null);
  return (
    <section className="panel history">
      <div className="historyTop">
        <h2>
          <ChartNoAxesCombined />
          AQI history and forecast
        </h2>
        <div className="ranges" aria-label="Days of history" role="group">
          {[7, 14, 30].map((n) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                onDaysChange(n);
                setActiveIndex(null);
              }}
            >
              {n}D
            </button>
          ))}
        </div>
      </div>
      {start && (
        <p className="period">
          Observed history · {formatDateRange(start, issue)}
        </p>
      )}
      <div className="plot" ref={plot}>
        <svg
          role="img"
          aria-label="Observed and predicted AQI by date. Use arrow keys to inspect readings."
          width="100%"
          height={h + 58}
          tabIndex={0}
          onFocus={() => setActiveIndex(targetIndex)}
          onBlur={() => setActiveIndex(null)}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
              e.preventDefault();
              setActiveIndex(
                Math.min(
                  targetIndex,
                  Math.max(
                    0,
                    (activeIndex ?? targetIndex) +
                      (e.key === "ArrowLeft" ? -1 : 1),
                  ),
                ),
              );
            }
            if (e.key === "Escape") setActiveIndex(null);
          }}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse") return;
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
            setActiveIndex(
              Math.max(0, Math.min(targetIndex, Math.round((x - left) / dx))),
            );
          }}
          onPointerLeave={() => setActiveIndex(null)}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <text x={23} y={ys(i * step) + 4} textAnchor="end">
                {i * step}
              </text>
              <path
                d={`M${left} ${ys(i * step)} H${right}`}
                stroke="var(--edge)"
              />
            </g>
          ))}
          <path className="observedLine" d={linePath(observedValues, xs, ys)} />
          <path className="predictedLine" d={linePath(predictedValues, xs, ys)} />
          {positions.map((i) => (
            <text key={dates[i]} x={xs(i)} y={h + 34} textAnchor="middle">
              {formatMonthDay(dates[i])}
            </text>
          ))}
          <text x={xs(targetIndex)} y={h + 49} textAnchor="middle">
            Target
          </text>
        </svg>
        {activeIndex !== null && dates[activeIndex] && (
          <output
            style={{
              left: Math.max(88, Math.min(width - 88, xs(activeIndex))),
            }}
          >
            <b>{formatDate(dates[activeIndex])}</b>
            <span>Observed {aqiLabel(observedValues[activeIndex])}</span>
            <span>Predicted {aqiLabel(predictedValues[activeIndex])}</span>
          </output>
        )}
        {!hasObservations ? (
          <small>No observations before the target in this range.</small>
        ) : (
          observations.some(({ aqi }) => aqi === null) && (
            <small>Gaps indicate missing observations.</small>
          )
        )}
      </div>
      <div
        className="historyComparison"
        role="group"
        aria-label={`Comparison for ${formatDate(target)}`}
      >
        <p>Target {formatDate(target)}</p>
        <span>
          <i aria-hidden="true" /> Observed <b>{aqiLabel(observed)}</b>
        </span>
        <span>
          <i aria-hidden="true" /> Predicted <b>{aqiLabel(predicted)}</b>
        </span>
      </div>
    </section>
  );
}
