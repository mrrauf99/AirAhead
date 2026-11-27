"""Preliminary, delayed AirNow county proxies for the experimental model only."""

import csv
import hashlib
import io
import json
import math
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile

import duckdb
import numpy as np

from backend.airnow import BASE, lines, parse_day, utc
from backend.archive import DATA, DAY, PARQUET, counties
from src.next_day_features import FEATURE_SQL, MEASUREMENTS, WINDOWS, PERIOD

CACHE = DATA / "live"
EPA = "https://aqs.epa.gov/aqsweb/airdata/"
SITES = EPA + "aqs_sites.zip"
# Inclusive upper breakpoints in tenths of a microgram, whole micrograms or ppb.
# AirNow supplies the AQI. Reject inconsistent values instead of recomputing labels.
PARAMETERS = {
    "PM2.5-24hr": ("UG/M3", "24", 10, (90, 354, 554, 1254, 2254, 3254)),
    "PM10-24hr": ("UG/M3", "24", 1, (54, 154, 254, 354, 424, 604)),
    "OZONE-8HR": ("PPB", "8", 1, (54, 70, 85, 105, 200)),
    # Some files report duration 1 for CO-8hr. Never map it to a model duration.
    "CO-8hr": ("PPM", "8", 10, (44, 94, 124, 154, 304, 504)),
}


def consistent(parameter, unit, duration, value, aqi):
    if parameter not in PARAMETERS or not math.isfinite(value) or value < 0:
        return False
    units, hours, scale, bounds = PARAMETERS[parameter]
    if unit != units or duration != hours or value > bounds[-1] / scale:
        return False
    x = math.floor(value * scale + 1e-8)
    lo = base = 0
    for hi, top in zip(bounds, (50, 100, 150, 200, 300, 500)):
        if x <= hi:
            expected = math.floor(base + (x - lo) * (top - base) / (hi - lo) + 0.5)
            return aqi == expected
        lo, base = hi + 1, top + 1
    return False


def csv_rows(raw, filename, *, max_bytes=64_000_000):
    with ZipFile(io.BytesIO(raw)) as archive:
        if archive.getinfo(filename).file_size > max_bytes:
            raise ValueError("Oversized EPA file")
        with archive.open(filename) as source:
            yield from csv.DictReader(io.TextIOWrapper(source, encoding="latin1"))


def registry(raw):
    records = {}
    for row in csv_rows(raw, "aqs_sites.csv"):
        site = row["State Code"] + row["County Code"] + row["Site Number"]
        if not site.isdigit() or len(site) != 9 or site.startswith("23901"):
            continue
        try:
            offset = int(row["GMT Offset"])
            start = date.fromisoformat(row["Site Established Date"])
            end = date.fromisoformat(row["Site Closed Date"] or "9999-12-31")
            lat, lon = float(row["Latitude"]), float(row["Longitude"])
        except ValueError:
            continue
        if -10 <= offset <= -5 and -90 <= lat <= 90 and -180 <= lon <= 180:
            records[site] = (start, end, offset, lat, lon)
    return records


def observations(raw, year):
    result = {}
    for row in csv_rows(raw, f"daily_aqi_by_county_{year}.csv"):
        code = row["State Code"] + row["County Code"]
        day, aqi = date.fromisoformat(row["Date"]), int(row["AQI"])
        if day.year == year and aqi >= 0 and code != "23901":
            result[code, day] = aqi
    return result


def geography():
    lookup = counties(2025, date(2025, 12, 31))
    with duckdb.connect(config={"threads": 1, "memory_limit": "96MB"}) as db:
        rows = db.execute("""
            SELECT geoid, arg_max(latitude,date), arg_max(longitude,date)
            FROM read_parquet(?) WHERE date >= DATE '2025-01-01'
            AND isfinite(latitude) AND isfinite(longitude) AND NOT is_mobile
            GROUP BY geoid
        """, [str(PARQUET)]).fetchall()
    return {g: (lat, lon) for g, lat, lon in rows if g in lookup}


def aggregate(raw, day, stations, geo, *, connecticut=None, partial=None):
    """The original replay rejects entire groups. Live estimates may use partial groups."""
    groups, invalid, rejected = defaultdict(dict), set(), set()
    for line in lines(raw):
        fields = line.split("|")
        if len(fields) != 13:
            continue
        stamp, site, _, param, unit, value, duration, _, index, _, lat, lon, full = fields
        code = site[:5]
        if code == "23901":
            continue
        if code.startswith("09") and connecticut is not None:
            match = connecticut.get(site)
            if not match or site not in stations or stations[site][3:] != tuple(match[1:]):
                continue
            code = match[0]
        if code not in geo or not full.startswith("840"):
            continue
        if index == "-999" and param in ("OZONE-1HR", "SO2-24HR"):
            continue
        key = site + "/" + param
        if key in rejected:
            continue
        try:
            start, end, offset, y, x = stations[site]
            concentration, aqi = float(value), int(index)
            if (full != "840" + site or parse_day(stamp) != day or not start <= day <= end
                    or not abs(float(lat) - y) <= 0.01 or not abs(float(lon) - x) <= 0.01
                    or key in groups[code]
                    or not consistent(param, unit, duration, concentration, aqi)):
                raise ValueError("Incompatible station reading")
            groups[code][key] = (offset, aqi, concentration if param == "OZONE-8HR" else None)
        except (KeyError, ValueError, OverflowError):
            invalid.add(code)
            rejected.add(key)
            groups[code].pop(key, None)
    for code, members in groups.items():
        offsets = {v[0] for v in members.values()}
        if len(offsets) != 1:
            continue
        if code in invalid:
            if partial is None:
                continue
            partial.add(code)
        peak = max(v[1] for v in members.values())
        ozone = max((v[2] for v in members.values() if v[2] is not None), default=None)
        # A peak is not a daily mean. PM2.5 lacks the 88101/88502 distinction.
        # PM10 does not establish the reference conditions. Leave these null.
        yield (code, day, *geo[code], peak, None if ozone is None else ozone / 1000,
               offsets.pop(), ",".join(sorted(members)))


def features(rows):
    """Same SQL as the archive. No target observations or weather in the relation."""
    missing = ", ".join(f"NULL::DOUBLE AS {m}" for m in MEASUREMENTS if m != "o3_8h_max")
    with duckdb.connect(config={"threads": 1, "memory_limit": "128MB"}) as db:
        db.execute("""CREATE TABLE inputs(geoid VARCHAR, date DATE, latitude DOUBLE,
            longitude DOUBLE, aqi INTEGER, o3_8h_max DOUBLE, zone INTEGER, membership VARCHAR)""")
        # Avoid a per-row database round trip during the offline replay.
        for i in range(0, len(rows), 500):
            batch = rows[i:i + 500]
            db.execute("INSERT INTO inputs VALUES " + ",".join(["(?,?,?,?,?,?,?,?)"] * len(batch)),
                       [v for row in batch for v in row])
        cols = db.execute(f"""
            WITH daily AS (SELECT *, {missing}, {PERIOD} AS period FROM inputs)
            SELECT geoid, date, zone, membership, {FEATURE_SQL} FROM daily {WINDOWS}
            ORDER BY geoid, date
        """).fetchnumpy()
    keys = list(zip(cols.pop("geoid"), cols.pop("date").astype("datetime64[D]").tolist(),
                    cols.pop("zone").tolist(), cols.pop("membership")))
    matrix = np.column_stack([np.ma.filled(col, np.nan) for col in cols.values()])
    return keys, tuple(cols), matrix


def daily_url(day):
    return f"{BASE}{day:%Y/%Y%m%d}/daily_data_v2.dat"


def closed_revision(day, released):
    # Dated files are revised throughout the following UTC day. Only use the
    # last scheduled update, never a partially observed day or a later rewrite.
    close = datetime.combine(day + 2 * DAY, datetime.min.time(), timezone.utc)
    return close - timedelta(minutes=10) <= released <= close


def fetch(url, path, ttl):
    """Bounded, conditional, checksum-checked fetch. The caller serializes refreshes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    sidecar = path.with_suffix(".json")
    headers, previous = {}, None
    if path.is_file() and sidecar.is_file():
        try:
            meta = json.loads(sidecar.read_text())
            raw = path.read_bytes()
            released, received, checked = (datetime.fromisoformat(meta[k])
                                          for k in ("released", "received", "checked"))
            if (meta["url"] == url and hashlib.sha256(raw).hexdigest() == meta["sha256"]
                    and released <= received <= checked <= utc()):
                previous = raw, released, received
                if utc() - checked < ttl:
                    return previous
                headers["If-Modified-Since"] = meta["modified"]
        except (KeyError, ValueError, TypeError):
            pass
    try:
        with urlopen(Request(url, headers=headers), timeout=20) as response:
            raw = response.read(6_000_001)
            stamp = response.headers["Last-Modified"]
            released = parsedate_to_datetime(stamp)
            received = utc()
            if (not raw or len(raw) > 6_000_000 or released > received
                    or (previous and released < previous[1])):
                raise ValueError("Invalid observation download")
            if url.endswith(".dat") and (not raw.endswith(b"\n") or b"|840" not in raw):
                raise ValueError("Incomplete daily data")
            if url.endswith(".zip"):
                with ZipFile(io.BytesIO(raw)) as archive:
                    if len(archive.infolist()) != 1:
                        raise ValueError("Unexpected EPA archive")
            meta = dict(url=url, modified=stamp, released=released.isoformat(),
                        received=received.isoformat(), sha256=hashlib.sha256(raw).hexdigest())
            temp = path.with_suffix(".part")
            temp.write_bytes(raw)
            temp.replace(path)
    except HTTPError as error:
        if error.code != 304 or previous is None:
            raise
        raw, released, received = previous
    meta["checked"] = utc().isoformat()
    temp = sidecar.with_suffix(".part")
    temp.write_text(json.dumps(meta))
    temp.replace(sidecar)
    return raw, released, received
