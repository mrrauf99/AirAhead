"""Distinct public contracts prevent cross-mode fallback."""

from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel


class Area(BaseModel):
    name: str
    state: str


class County(Area):
    geoid: str


class LiveCounty(County):
    on_demand: bool = False
    ready: bool
    first_target: date | None
    validated_leads: list[int]


class Estimate(BaseModel):
    target: date
    horizon: int
    days_ahead: int
    model_version: str
    predicted: int
    category: int
    validated: bool
    lower: int | None
    upper: int | None
    coverage: float | None
    pairs: int | None


class Experimental(BaseModel):
    source: Literal["open_meteo_cams_global"]
    historical: Literal[False]
    experimental: Literal[True]
    method: Literal["lightgbm"]
    county: County
    issue: date | None
    issued_at: datetime
    expires_at: datetime
    offset: int | None
    observation_days: int | None
    partial: bool
    through: date | None
    published: datetime | None
    received: datetime | None
    checked: datetime | None
    refreshing: bool
    delayed: bool
    unavailable: Literal["stale", "loading", "inputs", "horizon", "model"] | None
    forecasts: list[Estimate]


class CountyEvaluation(BaseModel):
    retrospective: Literal[True]
    verified_issue_time_availability: Literal[False]
    first_target: date
    last_target: date
    counties: int
    jurisdictions: int
    comparisons: int
    common_comparisons: int
    lightgbm_mae: float
    persistence_mae: float
    climatology_mae: float
    high_aqi_comparisons: int
    high_aqi_missed: int


class CityHour(BaseModel):
    at: int
    aqi: int | None
    values: list[float | None]


class CityOutlook(BaseModel):
    city: str
    source: Literal["open_meteo_cams_global"]
    updated: int
    reference: int
    hours: list[CityHour]


class Reading(BaseModel):
    date: date
    aqi: int | None


class Coverage(BaseModel):
    observed: list[date]
    predictable: list[date]


class Historical(BaseModel):
    historical: Literal[True]
    retrospective: Literal[True]
    method: Literal["lightgbm"]
    county: County
    issue: date
    target: date
    horizon: int
    model_version: str
    split: Literal["training", "training_refit", "validation", "early_stopping", "test", "outside_test"]
    unavailable: Literal["missing_issue", "missing_model", "boundary"] | None
    observed: int | None
    observed_category: int | None
    predicted: int | None
    category: int | None
    absolute_error: int | None
    test_errors: dict[str, float] | None
    history: list[Reading]
    predicted_history: list[Reading]


class AgencyReading(BaseModel):
    issue: date
    target: date
    hour: str
    zone: str
    kind: Literal["F", "O"]
    primary: bool
    pollutant: str
    aqi: int | None
    category: str
    action: str
    discussion: str
    agency: str


class Official(BaseModel):
    historical: Literal[False]
    method: Literal["airnow"]
    area: str
    state: str
    updated: datetime
    stale: bool
    forecasts: list[AgencyReading]
    current: AgencyReading | None
