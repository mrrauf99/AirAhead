import {
  Check,
  Eye,
  HeartPulse,
  PersonStanding,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { ExternalLink } from "./Site";
import { bands, categories, type Report } from "./archive";
import { formatDate, formatWeekday } from "./dates";
import { Category } from "./Category";

export function ForecastScale({ report }: { report?: Pick<Report, "category" | "predicted"> }) {
  if (report?.category == null || report.predicted == null) return null;
  const { category, predicted } = report;
  const fraction = Math.min(
    1,
    (predicted - bands[category]) / (bands[category + 1] - bands[category]),
  );
  const position = (step: number) => (step / categories.length) * 100 + "%";
  return (
    <div className="scale" aria-hidden="true">
      {categories.map(([name], index) => (
        <span key={name} style={{ background: `var(--band${index})` }} />
      ))}
      <i style={{ left: position(category + fraction) }} />
      {bands.map((limit, index) => (
        <small key={limit} style={{ left: position(index) }}>
          {limit}
        </small>
      ))}
    </div>
  );
}

export function Forecast({
  report,
  targetDate,
  error,
  onRetry,
}: {
  report?: Report;
  targetDate: string;
  error?: string;
  onRetry: () => void;
}) {
  const difference =
    report?.observed != null && report.predicted != null
      ? report.predicted - report.observed
      : null;
  const category = report?.category;
  const labels = {
    training: "Training · in-sample",
    training_refit: "Training · 2020 validation year reused in final fit",
    early_stopping: "Validation · early stopping",
    validation: "Validation · model comparison",
    test: "Unseen test period",
    outside_test: "Outside the test cohort · issue in training period",
  };
  return (
    <section className="summary forecast" aria-live="polite">
      <h2>
        <span>
          Archived forecast for{" "}
          <span className="weekday">{formatWeekday(targetDate)}, </span>
          {formatDate(targetDate)}
        </span>
      </h2>
      {error ? (
        <div className="notice">
          {error} <button onClick={onRetry}>Retry</button>
        </div>
      ) : !report ? (
        <div className="notice">Loading archive…</div>
      ) : category != null ? (
        <div className="reading flex flex-wrap items-center">
          <div className="quantity flex items-baseline">
            <strong>{report.predicted}</strong> US AQI
          </div>
          <Category index={category} className="category-large badge" />
        </div>
      ) : (
        <div className="notice">
          Forecast unavailable
          <p>
            {report.unavailable === "missing_model"
              ? "The model is unavailable. You can still explore recorded AQI."
              : report.unavailable === "boundary"
                ? "The county boundary changed between these dates."
                : "There’s no AQI reading for the issue date. Choose another day."}
          </p>
        </div>
      )}
      <ForecastScale report={report} />
      {report && (
        <div className="observed flex flex-wrap items-center">
          <span>
            <Eye size={20} />
            Observed AQI <b>{report.observed ?? "unavailable"}</b>
          </span>
          {difference !== null && (
            <span
              title={
                difference < 0
                  ? "Below the observation"
                  : difference === 0
                    ? "Exact match"
                    : "Above the observation"
              }
            >
              {difference === 0 ? (
                <>
                  Absolute error 0 <Check size={18} />
                  Exact match
                </>
              ) : (
                <>
                  {difference < 0 ? (
                    <TrendingDown size={19} />
                  ) : (
                    <TrendingUp size={19} />
                  )}
                  <span>
                    Absolute error {report.absolute_error}
                    <span className="unit">
                      {" "}
                      {Math.abs(difference) === 1 ? "point" : "points"}
                    </span>
                  </span>
                </>
              )}
            </span>
          )}
        </div>
      )}
      {report && <p className="split">{labels[report.split]}</p>}
    </section>
  );
}

export function Guidance({ category }: { category: Report["category"] }) {
  return (
    <section className="panel guidance flex flex-col">
      <h2>
        <HeartPulse />
        Health guidance
      </h2>
      {category === null ? (
        <p>No predicted category is available for this date.</p>
      ) : (
        ["General population", "Sensitive groups"].map((name, i) => (
          <div key={name} className="audience flex items-start">
            <span>{i ? <Users /> : <PersonStanding />}</span>
            <div>
              <h3>{name}</h3>
              <p>{categories[category][i + 1]}</p>
            </div>
          </div>
        ))
      )}
      <ExternalLink to="guides" size={18}>
        Official activity guides
      </ExternalLink>
    </section>
  );
}
