"""Public AirNow file products. Never use reporting areas as county model inputs."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from http.client import HTTPException as TransportError
from threading import Lock
from time import sleep
from typing import Annotated
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from fastapi import APIRouter, HTTPException, Query
from backend.schemas import Area, Official

BASE = "https://files.airnowtech.org/airnow/"
STATES = set(
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split()
)
OFFSETS = dict(
    EST=-5,
    EDT=-4,
    CST=-6,
    CDT=-5,
    MST=-7,
    MDT=-6,
    PST=-8,
    PDT=-7,
    AKST=-9,
    AKDT=-8,
    AST=-9,
    ADT=-8,
    HST=-10,
    HDT=-9,
)
router = APIRouter(prefix="/api/airnow")


def utc():
    return datetime.now(timezone.utc)


def parse_day(value):
    m, d, y = map(int, value.split("/"))
    return date(y + 2000 if y < 100 else y, m, d)


def lines(raw):
    try:
        return raw.decode("utf-8-sig").splitlines()
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace").splitlines()


def reports(raw):
    areas = defaultdict(list)
    for line in lines(raw):
        fields = line.split("|")
        if len(fields) != 17:
            continue
        (
            issued,
            valid,
            hour,
            zone,
            _,
            kind,
            primary,
            area,
            state,
            _,
            _,
            pollutant,
            value,
            category,
            action,
            discussion,
            agency,
        ) = fields
        if state not in STATES or not area or kind not in ("F", "O", "Y"):
            continue
        try:
            row = dict(
                issue=parse_day(issued),
                target=parse_day(valid),
                hour=hour,
                zone=zone,
                kind=kind,
                primary=primary == "Y",
                pollutant=pollutant,
                aqi=int(value) if value and value != "-999" else None,
                category=category,
                action=action,
                discussion=discussion,
                agency=agency,
            )
        except ValueError:
            continue
        if kind == "O":
            try:
                datetime.strptime(hour, "%H:%M")
            except ValueError:
                continue
        if (row["aqi"] is None and not category) or (row["aqi"] is not None and row["aqi"] < 0):
            continue
        areas[area, state].append(row)
    if not areas:
        raise ValueError("Empty reporting-area file")
    return areas


def zipcodes(raw):
    places = defaultdict(set)
    for line in lines(raw):
        fields = line.split("|")
        if len(fields) == 5:
            city, state, code = fields[:3]
            if state in STATES and len(code) == 5 and code.isdigit():
                places[code].add((city, state))
    if not places:
        raise ValueError("Empty ZIP lookup")
    return places


@dataclass
class Snapshot:
    data: dict
    updated: datetime
    checked: datetime
    headers: dict


def retry_delay(value, now):
    if not value:
        return 60
    try:
        return max(1, int(value))
    except ValueError:
        try:
            return max(1, (parsedate_to_datetime(value) - now).total_seconds())
        except (ValueError, TypeError):
            return 60


class Feed:
    def __init__(self, filename, parser, ttl, limit):
        self.url = BASE + "today/" + filename
        self.parser, self.ttl, self.limit = parser, ttl, limit
        self.lock = Lock()
        self.snapshot = None
        self.retry_at = None

    def refresh(self):
        old = self.snapshot
        headers = old.headers if old else {}
        for attempt in range(3):
            try:
                with urlopen(Request(self.url, headers=headers), timeout=10) as response:
                    raw = response.read(8_000_001)
                    if len(raw) > 8_000_000:
                        raise ValueError("Oversized AirNow response")
                    stamp = response.headers["Last-Modified"]
                    modified = parsedate_to_datetime(stamp) if stamp else utc()
                    if modified > utc() + timedelta(minutes=5) or (old and modified < old.updated):
                        raise ValueError("Invalid feed timestamp")
                    validators = {"If-Modified-Since": stamp} if stamp else {}
                    if response.headers["ETag"]:
                        validators["If-None-Match"] = response.headers["ETag"]
                    self.snapshot = Snapshot(self.parser(raw), modified, utc(), validators)
                    return
            except HTTPError as error:
                if error.code == 304 and old:
                    old.checked = utc()
                    return
                if error.code == 429 or error.headers.get("Retry-After"):
                    self.retry_at = utc() + timedelta(
                        seconds=retry_delay(error.headers.get("Retry-After"), utc())
                    )
                    return
                if error.code < 500:
                    break
            except (OSError, TransportError, ValueError, TypeError):
                pass
            if attempt < 2:
                sleep(0.5 * 2**attempt)
        self.retry_at = utc() + timedelta(minutes=1)

    def get(self):
        with self.lock:
            now = utc()
            if (not self.snapshot or now - self.snapshot.checked >= self.ttl) and (
                not self.retry_at or now >= self.retry_at
            ):
                self.retry_at = None
                self.refresh()
            snap = self.snapshot
            if not snap or utc() - snap.updated > self.limit:
                raise HTTPException(503, "Fresh AirNow data unavailable.")
            return snap, bool(self.retry_at) or utc() - snap.updated > self.ttl * 2


REPORTS = Feed("reportingarea.dat", reports, timedelta(minutes=15), timedelta(hours=1))
ZIP = Feed("cityzipcodes.csv", zipcodes, timedelta(days=1), timedelta(days=2))


@router.get("/areas", response_model=list[Area])
def areas(q: Annotated[str, Query(max_length=100)] = "", state: str = ""):
    if q.isdigit():
        if len(q) != 5:
            raise HTTPException(422, "Enter five ZIP digits.")
        items = ZIP.get()[0].data.get(q, set())
    else:
        items = REPORTS.get()[0].data.keys()
        items = [(city, st) for city, st in items if q.casefold() in f"{city} {st}".casefold()]
    return [dict(name=city, state=st) for city, st in sorted(items) if not state or st == state.upper()]


def select(rows, now):
    observations = [r for r in rows if r["kind"] == "O"]
    fallback = next((r["zone"] for r in observations if r["zone"] in OFFSETS), None)
    future = {}
    current = []
    for row in rows:
        offset = OFFSETS.get(row["zone"] or fallback)
        if offset is None:
            continue
        local = (now + timedelta(hours=offset)).date()
        if row["kind"] == "F" and row["issue"] <= local < row["target"]:
            key = row["target"], row["pollutant"]
            if key not in future or future[key]["issue"] < row["issue"]:
                future[key] = row
        elif row["kind"] == "O" and row["primary"] and row["target"] == local:
            current.append(row)
    return sorted(future.values(), key=lambda r: (r["target"], not r["primary"], r["pollutant"])), (
        max(current, key=lambda r: r["hour"].zfill(5)) if current else None
    )


@router.get("/forecast", response_model=Official)
def official(area: str, state: str):
    snap, stale = REPORTS.get()
    rows = snap.data.get((area, state))
    if not rows:
        raise HTTPException(404, "No reporting area.")
    forecasts, current = select(rows, utc())
    return dict(
        historical=False,
        method="airnow",
        area=area,
        state=state,
        updated=snap.updated,
        stale=stale,
        forecasts=forecasts,
        current=current,
    )
