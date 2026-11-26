"""Dated county observations and retrospective estimates."""

import json
import math
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

import duckdb
import numpy as np

from src.next_day_features import CHANGES, county_archive, for_horizon
from src.next_day_inference import AQIModel, RELEASE, RESEARCH

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PARQUET = DATA / "aqi_dataset.parquet"
COUNTIES = DATA / "counties.parquet"
FIRST, LAST = date(2000, 1, 1), date(2025, 12, 31)
DAY = timedelta(days=1)


@lru_cache(maxsize=26)
def annual(year):
    with duckdb.connect(config={"threads": 1, "memory_limit": "96MB"}) as db:
        return db.execute(
            """
            WITH monitored AS (
                SELECT DISTINCT geoid, state FROM read_parquet($archive)
                WHERE year(date) = $year AND state IS NOT NULL AND NOT is_mobile
                  AND geoid <> '23901' AND aqi IS NOT NULL
            )
            SELECT geoid, name, state, valid_from, valid_to FROM read_parquet($lookup)
            JOIN monitored USING (geoid, state)
            WHERE $year BETWEEN first_year AND last_year
        """,
            {"archive": str(PARQUET), "lookup": str(COUNTIES), "year": year},
        ).fetchall()


def counties(year: int, day=None):
    return {
        geoid: {"geoid": geoid, "name": name, "state": state}
        for geoid, name, state, start, end in annual(year)
        if day is None or start <= day <= end
    }


def category(aqi):
    if aqi is None:
        return None
    return sum(aqi > limit for limit in (50, 100, 150, 200, 300))


@lru_cache(maxsize=24)
def readings(geoid: str, year: int):
    # The earliest chart target is 29 days before the selected issue date.
    # Allow up to 59 days to reach its origin. The feature query adds lag history.
    return county_archive(PARQUET, geoid, date(year, 1, 1) - 60 * DAY, date(year, 12, 31))


def split(issue, target, horizon):
    if horizon > 1:
        if target.year <= 2020:
            return "training_refit" if target.year == 2020 else "training"
        return "test" if issue.year >= 2021 else "outside_test"
    if target.year <= 2021:
        return "training"
    return {2022: "early_stopping", 2023: "validation"}.get(target.year, "test")


def crosses_boundary(geoid, issue, target):
    return geoid in CHANGES and issue < CHANGES[geoid] <= target


def availability(geoid, year, horizon):
    _, rows = readings(geoid, year)
    start, end = date(year, 1, 1), date(year, 12, 31)
    observed, issues = [], []
    spans = [(a, b) for code, _, _, a, b in annual(year) if code == geoid]
    prior = (
        [(a, b) for code, _, _, a, b in annual(year - 1) if code == geoid] if year > FIRST.year else []
    )
    for offset in range((end - start).days + 1):
        day = start + offset * DAY
        if not any(a <= day <= b for a, b in spans):
            continue
        if day in rows:
            observed.append(day)
        issue = day - horizon * DAY
        if issue in rows and not crosses_boundary(geoid, issue, day):
            if any(a <= issue <= b for a, b in (spans if year == issue.year else prior)):
                issues.append(day)
    return {"observed": observed, "predictable": issues}


@lru_cache
def errors():
    path = ROOT / "reports" / "replay_errors.json"
    return json.loads(path.read_text()) if path.exists() else {}


def estimate(county: dict[str, str], issue: date, model: AQIModel | None, horizon=1):
    geoid = county["geoid"]
    lead = horizon * DAY
    target = issue + lead
    names, rows = readings(geoid, target.year)
    history_days = [issue - n * DAY for n in reversed(range(30))]
    chart_days = history_days + [issue + n * DAY for n in range(1, horizon + 1)]

    @lru_cache(maxsize=None)
    def spans(year):
        return [(start, end) for code, _, _, start, end in annual(year) if code == geoid]

    def valid(day):
        return FIRST <= day <= LAST and any(start <= day <= end for start, end in spans(day.year))

    def reading(day):
        row = rows.get(day)
        return None if row is None or math.isnan(row[0]) else int(row[0])

    def unavailable_for(day):
        origin = day - lead
        if crosses_boundary(geoid, origin, day):
            return "boundary"
        if not valid(origin) or reading(origin) is None:
            return "missing_issue"
        return "missing_model" if model is None else None

    predictions = {}
    # Replay one fixed lead over the chart dates using only each date's own origin row.
    eligible = [
        day for day in chart_days
        if valid(day) and not crosses_boundary(geoid, day, target) and unavailable_for(day) is None
    ]
    if model is not None and eligible:
        matrix = np.stack([rows[day - lead] for day in eligible])
        if horizon > 1:
            names, matrix = for_horizon(names, matrix, eligible, horizon)
        rounded = (math.floor(raw + 0.5) for raw in model.predict(names, matrix))
        predictions = dict(zip(eligible, rounded))
    predicted = predictions.get(target)
    observed = reading(target)
    absolute = None if predicted is None or observed is None else abs(predicted - observed)
    valid_issue = valid(issue)
    return dict(
        historical=True,
        retrospective=True,
        method="lightgbm",
        county=county,
        issue=issue,
        target=target,
        horizon=horizon,
        split=split(issue, target, horizon),
        model_version=RELEASE["model_version"] if horizon == 1 else RESEARCH["run_id"],
        unavailable=unavailable_for(target),
        predicted=predicted,
        category=category(predicted),
        observed=observed,
        observed_category=category(observed),
        absolute_error=absolute,
        test_errors=errors().get(str(horizon)),
        history=[
            {
                "date": d,
                "aqi": reading(d) if valid_issue and not crosses_boundary(geoid, d, issue) else None,
            }
            for d in history_days
        ],
        predicted_history=[{"date": d, "aqi": predictions.get(d)} for d in chart_days[:-1]],
    )
