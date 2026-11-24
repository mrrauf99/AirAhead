"""The frozen model's calendar-day features for a single county archive."""

from datetime import date, timedelta
from pathlib import Path

import duckdb
import numpy as np

from src.next_day_inference import CONTRACT, DIRECT_FEATURES, FEATURES


CHANGES = {
    code: date.fromisoformat(day)
    for day, codes in CONTRACT["boundary_changes"].items()
    for code in codes
}
PERIOD = (
    "CASE "
    + " ".join(f"WHEN geoid='{code}' AND date>=DATE '{day}' THEN 1" for code, day in CHANGES.items())
    + " ELSE 0 END"
)


def for_horizon(names, matrix, targets, horizon):
    """Adapt the shared issue-time history to the direct model's contract."""
    if tuple(names) != FEATURES or horizon not in range(1, 31):
        raise ValueError("Invalid history or horizon")
    dates = np.asarray(targets, dtype="datetime64[D]")
    if dates.shape != (len(matrix),):
        raise ValueError("One target date per row required")
    angle = 2 * np.pi * ((dates - dates.astype("datetime64[Y]")).astype(int) + 1) / 365.25
    columns = dict(zip(names, matrix.T))
    columns.pop("geo_missing")
    columns.update(
        target_month=dates.astype("datetime64[M]").astype(int) % 12 + 1,
        target_weekday=(dates.astype(int) + 3) % 7 + 1,
        season_sin=np.sin(angle),
        season_cos=np.cos(angle),
        forecast_horizon=np.full(len(matrix), horizon),
    )
    if tuple(columns) != DIRECT_FEATURES:
        raise ValueError("Direct feature order mismatch")
    return tuple(columns), np.column_stack(tuple(columns.values())).astype(np.float32)


POLLUTANTS = (
    "pm25_88101_1h",
    "pm25_88101_24h",
    "pm25_88502_1h",
    "pm25_88502_24h",
    "pm10_24h",
    "o3_8h",
    "no2_1h",
    "so2_1h",
    "so2_3h",
    "co_1h",
    "co_8h",
)
MEASUREMENTS = tuple(f"{p}_{stat}" for p in POLLUTANTS for stat in ("mean", "max"))
LAGS = (1, 2, 3, 7, 14, 30)


def _feature_sql():
    # The WHERE clause restricts the window partition to one GEOID. Calendar
    # features need only the next date, never the next observation.
    expressions = {
        "latest_aqi": "aqi",
        "latitude": "latitude",
        "longitude": "longitude",
        "geo_missing": "latitude IS NULL OR longitude IS NULL",
        "pollutants_missing": " + ".join(f"({m} IS NULL)::INT" for m in MEASUREMENTS),
        "target_month": "month(date + 1)",
        "target_weekday": "isodow(date + 1)",
        "season_sin": "sin(2 * pi() * dayofyear(date + 1) / 365.25)",
        "season_cos": "cos(2 * pi() * dayofyear(date + 1) / 365.25)",
        **{m: m for m in MEASUREMENTS},
    }
    for days in LAGS:
        expressions[f"aqi_lag_{days}"] = (
            f"max(aqi) OVER (PARTITION BY geoid,period ORDER BY date RANGE BETWEEN {days} PRECEDING AND {days} PRECEDING)"
        )
    for days, window in [(7, "week"), (30, "month_window")]:
        for stat, aggregate in [("mean", "avg"), ("std", "stddev_samp"), ("count", "count")]:
            expressions[f"aqi_{stat}_{days}"] = f"{aggregate}(aqi) OVER {window}"
    expressions["ozone_mean_7"] = "avg(o3_8h_mean) OVER week"
    expressions["pm25_mean_7"] = "avg(pm25_88101_24h_mean) OVER week"
    return ", ".join(f"({expr})::FLOAT AS {name}" for name, expr in expressions.items())


FEATURE_SQL = _feature_sql()


WINDOWS = """WINDOW week AS (PARTITION BY geoid,period ORDER BY date RANGE BETWEEN 6 PRECEDING AND CURRENT ROW),
                   month_window AS (PARTITION BY geoid,period ORDER BY date RANGE BETWEEN 29 PRECEDING AND CURRENT ROW)"""


def county_archive(path: Path, geoid: str, first: date, last: date):
    """Read once per county. Keep dates outside the contiguous float32 matrix."""
    with duckdb.connect(config={"threads": 1, "memory_limit": "96MB"}) as db:
        columns = db.execute(
            f"""
            WITH daily AS (
                SELECT *, {PERIOD} AS period FROM read_parquet(?)
                WHERE geoid = ? AND {CONTRACT["eligibility_sql"]}
                AND date BETWEEN ? AND ?
            )
            SELECT date, {FEATURE_SQL} FROM daily {WINDOWS}
            ORDER BY date
        """,
            [str(path), geoid, first - timedelta(days=max(LAGS)), last],
        ).fetchnumpy()

    dates = columns.pop("date").astype("datetime64[D]").tolist()
    if len(set(dates)) != len(dates):
        raise ValueError("Duplicate county-day in the archive.")
    matrix = np.column_stack([np.ma.filled(col, np.nan) for col in columns.values()])
    return tuple(columns), dict(zip(dates, matrix))
