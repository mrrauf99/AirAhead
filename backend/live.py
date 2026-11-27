"""Single-worker collection and issuance of delayed experimental forecasts."""

import json
import logging
import math
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from threading import Event, Lock, Thread
from urllib.error import HTTPError

import numpy as np

from backend.airnow import STATES, utc
from backend.archive import DATA, DAY, ROOT, category, crosses_boundary
from backend.observations import (
    CACHE, EPA, SITES, aggregate, closed_revision, daily_url, features, fetch,
    observations, registry,
)
from src.next_day_features import for_horizon
from src.next_day_inference import FEATURES, RELEASE, RESEARCH

LOG = logging.getLogger(__name__)
HOUR = timedelta(hours=1)
MANIFEST = ROOT / "reports" / "live_release.json"


@lru_cache(maxsize=1)
def geography_index():
    data = json.loads((DATA / "live_geography.json").read_text(encoding="utf-8"))
    places = data["counties"]
    if {p["state"] for p in places.values()} != STATES or "23901" in places:
        raise ValueError("Invalid US live county index")
    return data


def identity(place):
    return {key: place[key] for key in ("geoid", "name", "state")}


def validated():
    if not MANIFEST.exists():
        return {}
    manifest = json.loads(MANIFEST.read_text())
    if (manifest["version"] != 1 or
            manifest["models"] != [RELEASE["sha256"], RESEARCH["sha256"]]):
        return {}
    return manifest["counties"]


@dataclass(frozen=True)
class Inputs:
    vector: np.ndarray
    offset: int
    sites: str
    partial: bool
    in_epa_file: bool


@dataclass(frozen=True)
class Batch:
    through: date
    published: datetime
    received: datetime
    checked: datetime
    inputs: dict[str, Inputs]


def collect(stop):
    through = utc().date() - 2 * DAY
    raw, _, _ = fetch(SITES, CACHE / "sites.zip", DAY)
    stations = registry(raw)
    # AirData lags months. Its absence prevents a validation badge, but active
    # AQS sites can still supply an unvalidated estimate.
    year = through.year if through.month >= 7 else through.year - 1
    raw, _, _ = fetch(EPA + f"daily_aqi_by_county_{year}.zip", CACHE / f"epa-{year}.zip", DAY)
    monitored = {g for g, _ in observations(raw, year)}
    index = geography_index()
    geo = {g: (p["latitude"], p["longitude"]) for g, p in index["counties"].items()}
    rows, incomplete = [], set()
    for age in range(31):
        if stop.is_set():
            return None
        day = through - age * DAY
        try:
            raw, released, received = fetch(daily_url(day), CACHE / f"{day}.dat",
                                            timedelta(minutes=10) if not age else 35 * DAY)
        except HTTPError as error:
            if age and error.code == 404:
                continue
            raise
        if not closed_revision(day, released):
            if age:
                continue
            raise ValueError(f"No completed revision for {day}")
        if not age:
            published, arrived = released, received
        partial = set()
        rows.extend(aggregate(raw, day, stations, geo, connecticut=index["connecticut"],
                              partial=partial))
        incomplete.update((g, day) for g in partial)
    # Prefer the strict replay history whenever it suffices. Otherwise use the
    # compatible subset of measurements, withholding all calibration claims.
    complete = Counter(g for g, d, *_ in rows if d > through - 30 * DAY
                       and (g, d) not in incomplete)
    partial = {g for g, _ in incomplete if complete[g] < 25 or (g, through) in incomplete}
    rows = [row for row in rows if row[0] in partial or row[:2] not in incomplete]
    inputs = {}
    if rows:
        keys, names, matrix = features(rows)
        if names != FEATURES:
            raise ValueError("Invalid live feature schema")
        for i, (code, day, offset, members) in enumerate(keys):
            if day == through and matrix[i, names.index("aqi_count_30")] >= 25:
                inputs[code] = Inputs(matrix[i:i+1].copy(), offset, members,
                                      code in partial, code in monitored)
    # Only manage the collector's dated cache, never the archived research inputs.
    for path in CACHE.glob("????-??-??.dat"):
        if date.fromisoformat(path.stem) < through - 31 * DAY:
            path.unlink()
            path.with_suffix(".json").unlink(missing_ok=True)
    for path in CACHE.glob("epa-????.zip"):
        if int(path.stem[4:]) < year - 1:
            path.unlink()
            path.with_suffix(".json").unlink(missing_ok=True)
    return Batch(through, published, arrived, utc(), inputs)


class LiveService:
    def __init__(self):
        self.rules = validated()
        self.batch = None
        self.lock = Lock()
        self.stop = Event()
        self.wake = Event()
        self.running = False
        self.last = None
        self.failed = False

    def start(self):
        self.stop.clear()
        self.thread = Thread(target=self.run, name="observations", daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        self.wake.set()
        self.thread.join(timeout=22)

    def request(self):
        with self.lock:
            if self.running or self.wake.is_set() or (
                self.last and utc() - self.last < timedelta(minutes=10)
            ):
                return False
            self.wake.set()
            return True

    def run(self):
        while not self.stop.is_set():
            with self.lock:
                self.running = True
                self.wake.clear()
            try:
                batch = collect(self.stop)
                if batch is not None:
                    self.batch = batch
                    self.failed = False
            except Exception:
                self.failed = True
                LOG.exception("Could not update experimental observations")
            finally:
                with self.lock:
                    self.running = False
                    self.last = utc()
            now = utc()
            midnight = datetime.combine(now.date() + DAY, datetime.min.time(), timezone.utc)
            self.wake.wait(min(3600, (midnight - now).total_seconds() + 5))

    def calibration(self, geoid, inputs):
        rule = self.rules.get(geoid)
        if (rule and inputs.in_epa_file and not inputs.partial
                and inputs.offset == rule["offset"] and inputs.sites == rule["sites"]):
            return rule["leads"]
        return {}

    def lookup(self, available=True):
        batch, now = self.batch, utc()
        usable = available and batch and fresh(batch, now)
        choices = []
        for g, place in geography_index()["counties"].items():
            inputs = batch.inputs.get(g) if usable else None
            first = None
            screened = []
            if inputs:
                today = (now + timedelta(hours=inputs.offset)).date()
                first = today + DAY
                screened = [int(h) for h in self.calibration(g, inputs)
                            if batch.through + int(h) * DAY >= first]
            choices.append(dict(**identity(place), ready=bool(inputs), first_target=first,
                                validated_leads=sorted(screened)))
        return sorted(choices, key=lambda c: (not c["ready"], not c["validated_leads"],
                                              c["name"], c["state"]))

    def forecast(self, geoid, single, direct, horizon=None):
        place = geography_index()["counties"].get(geoid)
        if not place:
            return None
        batch, now = self.batch, utc()
        inputs = batch.inputs.get(geoid) if batch else None
        issue = None
        expires = now
        if inputs:
            offset = timezone(timedelta(hours=inputs.offset))
            issue = now.astimezone(offset).date()
            expires = min(datetime.combine(issue + DAY, datetime.min.time(), offset),
                          datetime.combine(now.date() + DAY, datetime.min.time(), timezone.utc),
                          batch.checked + 2 * HOUR)
        result = dict(historical=False, method="lightgbm", experimental=True, county=identity(place),
                      issue=issue, issued_at=now, expires_at=expires,
                      offset=inputs.offset if inputs else None,
                      observation_days=int(inputs.vector[0, FEATURES.index("aqi_count_30")]) if inputs else None,
                      partial=inputs.partial if inputs else False,
                      through=batch.through if batch else None,
                      published=batch.published if batch else None,
                      received=batch.received if batch else None,
                      checked=batch.checked if batch else None,
                      refreshing=self.running or self.wake.is_set(), delayed=self.failed,
                      unavailable=None, forecasts=[])
        if not batch or not fresh(batch, now):
            result["unavailable"] = "stale" if batch or self.failed else "loading"
        elif inputs is None:
            result["unavailable"] = "inputs"
        else:
            leads = [h for h in range(1, 31) if (horizon is None or h == horizon)
                     and batch.through + h * DAY > issue
                     and not crosses_boundary(geoid, batch.through, batch.through + h * DAY)]
            calibration = self.calibration(geoid, inputs)
            values = predict_leads(single, direct, inputs.vector, batch.through, leads)
            for h, raw in values.items():
                target = batch.through + h * DAY
                value = math.floor(raw + 0.5)
                evidence = calibration.get(str(h))
                result["forecasts"].append(dict(
                    target=target, horizon=h, days_ahead=(target - issue).days,
                    model_version=RELEASE["model_version"] if h == 1 else RESEARCH["run_id"],
                    predicted=value, category=category(value), validated=bool(evidence),
                    lower=max(0, value - evidence["radius"]) if evidence else None,
                    upper=value + evidence["radius"] if evidence else None,
                    coverage=evidence["coverage"] if evidence else None,
                    pairs=evidence["pairs"] if evidence else None,
                ))
            if not result["forecasts"]:
                result["unavailable"] = "model" if leads else "horizon"
        return result


def predict_leads(single, direct, vector, through, leads):
    """Batch direct leads for one county. No recursive estimates or agency fallback."""
    values = {}
    if single and 1 in leads:
        values[1] = single.predict(FEATURES, vector)[0]
    multi = [h for h in leads if h > 1]
    if direct and multi:
        rows = [for_horizon(FEATURES, vector, [through + h * DAY], h) for h in multi]
        values.update(zip(multi, direct.predict(rows[0][0], np.vstack([x for _, x in rows]))))
    return values


def fresh(batch, now):
    return (batch.published <= batch.received <= batch.checked <= now
            and closed_revision(batch.through, batch.published)
            and now - batch.checked < 2 * HOUR
            and batch.through == now.date() - 2 * DAY)
