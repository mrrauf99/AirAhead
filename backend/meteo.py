"""Experimental county-point CAMS Global proxies from Open-Meteo."""

import json
import os
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
from threading import Lock
from time import monotonic
from urllib.parse import urlencode
from urllib.request import urlopen

DAY = timedelta(days=1)
# Current US standard offsets. Windows installations may lack the IANA database.
# The API's utc_offset_seconds can include DST, so group Unix hours ourselves.
STANDARD = {
    "America/" + zone: offset
    for offset, zones in {
        -5: "New_York Detroit Indiana/Indianapolis Indiana/Marengo Indiana/Petersburg "
            "Indiana/Vevay Indiana/Vincennes Indiana/Winamac Kentucky/Louisville Kentucky/Monticello",
        -6: "Chicago Indiana/Knox Indiana/Tell_City Menominee North_Dakota/Beulah "
            "North_Dakota/Center North_Dakota/New_Salem",
        -7: "Denver Boise Phoenix",
        -8: "Los_Angeles",
        -9: "Anchorage Juneau Metlakatla Nome Sitka Yakutat",
        -10: "Adak",
    }.items()
    for zone in zones.split()
}
STANDARD["Pacific/Honolulu"] = -10

# Keys are limited to the runtime county index. Serialize only same-county misses.
_locks = {}
_cache = {}


def _fetch(place):
    return fetch_hourly(place, ("us_aqi",), timezone="auto", past_days=32, forecast_days=1)


def fetch_hourly(place, fields, **window):
    params = dict(latitude=place["latitude"], longitude=place["longitude"],
                  domains="cams_global", hourly=",".join(fields),
                  timeformat="unixtime", **window)
    key = os.getenv("OPEN_METEO_API_KEY", "").strip()
    host = "air-quality-api.open-meteo.com"
    if key:
        host = "customer-" + host
        params["apikey"] = key
    try:
        with urlopen(f"https://{host}/v1/air-quality?{urlencode(params)}", timeout=10) as response:
            raw = response.read(100_001)
    except (OSError, HTTPException):
        raise ValueError("Open-Meteo request failed") from None
    if len(raw) > 100_000:
        raise ValueError("Oversized hourly response")
    return json.loads(raw)


def _through(now, offset):
    return (now.astimezone(timezone.utc) + timedelta(hours=offset)).date() - DAY


def standard_offset(place, data):
    offset = STANDARD[data["timezone"]]
    if (data["utc_offset_seconds"] not in (3600 * offset, 3600 * (offset + 1))
            or data["hourly_units"]["time"] != "unixtime"
            or data["hourly_units"]["us_aqi"] != "USAQI"
            or not abs(data["latitude"] - place["latitude"]) < 0.6
            or not abs((data["longitude"] - place["longitude"] + 180) % 360 - 180) < 0.6):
        raise ValueError("Unexpected hourly metadata")
    return offset

def _daily(place, now, data):
    offset = standard_offset(place, data)
    through = _through(now, offset)
    zone = timezone(timedelta(hours=offset))
    end = int(datetime.combine(through + DAY, datetime.min.time(), zone).timestamp())
    start = end - 31 * 86400
    hourly = data["hourly"]
    values = []
    for stamp, value in zip(hourly["time"], hourly["us_aqi"], strict=True):
        if start <= stamp < end:
            if (stamp != start + len(values) * 3600 or type(value) is not int
                    or not 0 <= value <= 2_147_483_647):
                raise ValueError("Invalid hourly series")
            values.append(value)
    if len(values) != 31 * 24:
        raise ValueError("Incomplete hourly series")

    # Modelled daily peaks only. No matching EPA pollutant methods or station roster.
    rows = tuple(
        (place["geoid"], through - (30 - i) * DAY, place["latitude"], place["longitude"],
         max(values[i * 24:(i + 1) * 24]), None, offset, "")
        for i in range(31)
    )
    return rows, through, offset


def history(place, now):
    """Return exactly 31 completed standard days, last date, offset and UTC receipt."""
    code = place["geoid"]
    with _locks.setdefault(code, Lock()):
        expires, result = _cache.get(code, (0, None))
        if monotonic() < expires:
            if result is None:
                raise ValueError("Open-Meteo history temporarily unavailable")
            if result[1] == _through(now, result[2]):
                return result
        try:
            data = _fetch(place)
            received = datetime.now(timezone.utc)
            result = (*_daily(place, now, data), received)
        except (OSError, HTTPException, KeyError, TypeError, ValueError, OverflowError):
            # Never propagate a URL containing credentials or reuse yesterday's cache.
            _cache[code] = monotonic() + 60, None
            raise ValueError("Open-Meteo history unavailable or incomplete") from None
        _cache[code] = monotonic() + 1800, result
        return result
