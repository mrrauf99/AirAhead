"""County forecasts using only completed Open-Meteo CAMS days."""
import json
import math
from datetime import datetime, timedelta, timezone
from functools import lru_cache

from backend import meteo
from backend.airnow import utc
from backend.archive import DAY, ROOT, category, crosses_boundary
from backend.live import identity, predict_leads
from backend.observations import features
from backend.schemas import CountyEvaluation
from src.next_day_inference import FEATURES, RESEARCH

SOURCE = "open_meteo_cams_global"
EVALUATION = ROOT / "reports" / "meteo_validation_2026.json"


@lru_cache(maxsize=1)
def evaluation_summary():
    """Read the public aggregates from the saved study without running a replay."""
    report = json.loads(EVALUATION.read_text(encoding="utf-8"))
    if report["model_sha256"] != RESEARCH["sha256"]:
        raise ValueError("Evaluation does not match the direct forecast model")
    scores = report["forecasts"]["overall"]["all"]
    lightgbm = scores["lightgbm"]
    return CountyEvaluation(
        retrospective=report["retrospective"],
        verified_issue_time_availability=report["verified_issue_time_availability"],
        first_target=report["target_dates"][0],
        last_target=report["target_dates"][1],
        counties=len(report["scored_geoids"]),
        jurisdictions=sum(count > 0 for count in report["scored_locations_by_state"].values()),
        comparisons=lightgbm["pairs"],
        common_comparisons=scores["matched_lightgbm"]["pairs"],
        lightgbm_mae=scores["matched_lightgbm"]["mae"],
        persistence_mae=scores["matched_persistence"]["mae"],
        climatology_mae=scores["matched_climatology"]["mae"],
        high_aqi_comparisons=lightgbm["above_100"],
        high_aqi_missed=lightgbm["missed_100"],
    )


def forecast(place, single, direct, horizon, lock):
    now = utc()
    result = dict(source=SOURCE, historical=False, experimental=True, method="lightgbm",
                  county=identity(place), issue=None, offset=None, through=None,
                  issued_at=now, expires_at=now, checked=None, received=None, published=None,
                  observation_days=None, partial=True, refreshing=False, delayed=False,
                  unavailable="inputs", forecasts=[])
    try:
        rows, through, offset, received = meteo.history(place, now)
    except (OSError, ValueError, RuntimeError):
        result.update(unavailable="stale", delayed=True)
        return result

    now = utc()
    zone = timezone(timedelta(hours=offset))
    issue = now.astimezone(zone).date()
    if through != issue - DAY or not received <= now < received + DAY:
        result.update(unavailable="stale", delayed=True)
        return result
    result.update(issue=issue, issued_at=now, offset=offset, through=through,
                  expires_at=min(datetime.combine(issue + DAY, datetime.min.time(), zone),
                                 received + DAY), checked=received, received=received)
    geoid = place["geoid"]
    if not rows or any(r[0] != geoid or not through - 30 * DAY <= r[1] <= through for r in rows):
        return result
    if len({r[1] for r in rows}) != len(rows):
        return result
    keys, names, matrix = features(rows)
    if names != FEATURES or keys[-1][1] != through:
        return result
    count = int(matrix[-1, names.index("aqi_count_30")])
    result["observation_days"] = count
    if count < 25:
        return result

    # Yesterday is the last complete day. Lead one is already today.
    leads = [h for h in range(2, 31) if horizon in (None, h)
             and not crosses_boundary(geoid, through, through + h * DAY)]
    if not leads:
        result["unavailable"] = "horizon"
        return result
    with lock:
        values = predict_leads(single, direct, matrix[-1:], through, leads)
    for h, raw in values.items():
        value = math.floor(raw + 0.5)
        result["forecasts"].append(dict(
            target=through + h * DAY, horizon=h, days_ahead=h - 1,
            model_version=RESEARCH["run_id"], predicted=value, category=category(value),
            validated=False, lower=None, upper=None, coverage=None, pairs=None))
    result["unavailable"] = None if values else "model"
    return result
