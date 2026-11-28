"""On-demand hourly CAMS Global estimates for a fixed set of city locations."""

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from time import monotonic

from fastapi import APIRouter, HTTPException

from backend.meteo import fetch_hourly
from backend.schemas import CityOutlook

router = APIRouter()
SOURCE = "open_meteo_cams_global"
PLACES = {
    city["id"]: city for city in json.loads(
        Path(__file__).resolve().with_name("cities.json").read_text(encoding="utf-8")
    )
}
POLLUTANTS = ("pm2_5", "pm10", "ozone", "nitrogen_dioxide", "sulphur_dioxide",
              "carbon_monoxide")
FIELDS = ("us_aqi", *POLLUTANTS)
HOUR = 3600
PAST = 12
FUTURE = 72
_locks = {key: Lock() for key in PLACES}
_cache = {}


def hour_start(now):
    return int(now.timestamp()) // HOUR * HOUR


def parse(place, data, received):
    units = data["hourly_units"]
    if (units["time"] != "unixtime" or units["us_aqi"] != "USAQI"
            or any(units[name] != "μg/m³" for name in POLLUTANTS)
            or not abs(data["latitude"] - place["latitude"]) < 0.6
            or not abs(data["longitude"] - place["longitude"]) < 0.6):
        raise ValueError("Unexpected hourly metadata")

    hourly = data["hourly"]
    timeline = {}
    for stamp, aqi, *values in zip(hourly["time"], *(hourly[name] for name in FIELDS), strict=True):
        if type(stamp) is not int or stamp % HOUR or stamp in timeline:
            raise ValueError("Invalid hourly timestamps")
        index = aqi if type(aqi) is int and 0 <= aqi <= 2_147_483_647 else None
        concentrations = [
            value if type(value) in (int, float) and math.isfinite(value) and value >= 0 else None
            for value in values
        ]
        timeline[stamp] = (index, concentrations)

    reference = hour_start(received)
    rows = []
    for offset in range(-PAST, FUTURE + 1):
        stamp = reference + offset * HOUR
        aqi, values = timeline.get(stamp, (None, [None] * len(POLLUTANTS)))
        rows.append(dict(at=stamp, aqi=aqi, values=values))
    return dict(city=place["id"], source=SOURCE, updated=int(received.timestamp()),
                reference=reference, hours=rows)


@router.get("/api/city/air-quality", response_model=CityOutlook)
def air_quality(city: str):
    place = PLACES.get(city)
    if not place:
        raise HTTPException(404, "City is unavailable.")
    with _locks[city]:
        expires, result = _cache.get(city, (0, None))
        if monotonic() < expires:
            if result is None:
                raise HTTPException(503, "Hourly air quality is temporarily unavailable.")
            if result["reference"] == hour_start(datetime.now(timezone.utc)):
                return result
        try:
            data = fetch_hourly(place, FIELDS, past_hours=13, forecast_hours=75)
            result = parse(place, data, datetime.now(timezone.utc))
        except (ValueError, KeyError, TypeError, OverflowError):
            _cache[city] = (monotonic() + 60, None)
            raise HTTPException(503, "Hourly air quality is temporarily unavailable.") from None
        _cache[city] = (monotonic() + 900, result)
        return result
