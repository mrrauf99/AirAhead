"""AirAhead historical, experimental and official forecasts."""

import logging
from datetime import date, timedelta
from threading import Lock
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from backend.schemas import Historical, County, Coverage, CountyEvaluation, Experimental, LiveCounty
from backend.airnow import router
from backend.city_aqi import router as city_router
from backend.live import geography_index, identity
from backend.outlook import forecast as county_outlook, evaluation_summary, SOURCE
from backend.archive import FIRST, LAST, ROOT, availability, counties, estimate
from src.next_day_inference import AQIModel, MODEL_PATH, DIRECT_PATH

inference = Lock()
app = FastAPI(title="AirAhead")
# Cloud Run does not compress responses itself.
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.include_router(router)
app.include_router(city_router)
model = AQIModel() if MODEL_PATH.is_file() else None
direct = AQIModel(DIRECT_PATH, direct=True) if DIRECT_PATH.is_file() else None
if model is None or direct is None:
    logging.getLogger(__name__).warning("One or more forecast artifacts unavailable")

Horizon = Annotated[int, Query(ge=1, le=30)]
Geoid = Annotated[str, Query(pattern=r"^[0-9]{5}$")]


def check_date(day):
    if not FIRST <= day <= LAST:
        raise HTTPException(404, "Date outside archive coverage.")


@app.get("/api/live/counties", response_model=list[LiveCounty])
def live_counties():
    places = geography_index()["counties"].values()
    return [dict(**identity(p), ready=False, first_target=None, validated_leads=[],
                 on_demand=True) for p in sorted(places, key=lambda p: (p["name"], p["state"]))]


@app.get("/api/live/status")
def live_status():
    places = geography_index()["counties"]
    return dict(source=SOURCE, on_demand=True, ready=direct is not None,
                searchable=len(places), jurisdictions=sorted({p["state"] for p in places.values()}),
                next_day_loaded=model is not None, direct_loaded=direct is not None)


@app.get("/api/live/forecast", response_model=Experimental)
def experimental(geoid: Geoid, horizon: Horizon | None = None):
    place = geography_index()["counties"].get(geoid)
    if not place:
        raise HTTPException(404, "Unknown county.")
    return county_outlook(place, model, direct, horizon, inference)


@app.get("/api/live/evaluation", response_model=CountyEvaluation)
def live_evaluation():
    try:
        return evaluation_summary()
    except (OSError, KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(503, "County evaluation is unavailable.") from None


@app.get("/api/counties", response_model=list[County])
def lookup(issue: date | None = None, target: date | None = None, state: str | None = None):
    if (issue is None) == (target is None):
        raise HTTPException(422, "Select one date.")
    day = issue or target
    check_date(day)
    values = counties(day.year, day).values()
    return sorted(
        (c for c in values if not state or c["state"] == state.upper()),
        key=lambda c: (c["name"], c["state"]),
    )


@app.get("/api/availability", response_model=Coverage)
def coverage(geoid: Geoid, year: Annotated[int, Query(ge=2000, le=2025)], horizon: Horizon = 1):
    if geoid not in counties(year):
        raise HTTPException(404, "No county coverage that year.")
    return availability(geoid, year, horizon)


@app.get("/api/forecast", response_model=Historical)
def forecast(geoid: Geoid, issue: date | None = None, target: date | None = None, horizon: Horizon = 1):
    if (issue is None) == (target is None):
        raise HTTPException(422, "Select issue or target.")
    delta = timedelta(days=horizon)
    if issue:
        check_date(issue)
        target = issue + delta
    check_date(target)
    issue = target - delta
    county = counties(target.year, target).get(geoid)
    if not county:
        raise HTTPException(404, "No monitored county for that date.")
    with inference:
        return estimate(county, issue, model if horizon == 1 else direct, horizon)


dist = ROOT / "frontend" / "dist"
if dist.is_dir():
    @app.middleware("http")
    async def cache_headers(request, call_next):
        response = await call_next(request)
        if response.headers.get("content-type", "").startswith("text/html"):
            # Recheck pages so a new release never points at removed assets.
            response.headers["Cache-Control"] = "no-cache"
        elif request.url.path.startswith("/assets/") and response.status_code == 200:
            # Vite puts a content hash in every asset name.
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response

    # Let visitors open a guide directly or refresh a client-side route.
    def site_page():
        return FileResponse(dist / "index.html")

    for slug in (
        "aqi-guide",
        "methodology",
        "about",
        "faq",
        "data-sources",
        "privacy",
        "accessibility",
    ):
        app.add_api_route(f"/{slug}", site_page, include_in_schema=False)

    app.mount("/", StaticFiles(directory=dist, html=True))

