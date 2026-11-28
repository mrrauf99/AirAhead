# Open-Meteo input compatibility check

December 28, 2026. Keep the existing source. Both frozen models accepted a provisional AQI history, but the sampled inputs differed materially from county observations. This check did not score model predictions, select a new aggregation method or authorize a source change.

## Sample and availability

We used representative points from the existing Census county lookup. Within each state and DC we selected the county with the most January 2026 EPA days, breaking ties by total reporting sites and then lookup order. Where no record matched we used the first location. We added the first other location without a January match in AK, AL, AZ, CA, FL, HI, ME, MT, NY, TX, WA and WY. Missing matches in this EPA snapshot do not establish a lack of monitoring.

All 63 points returned complete hourly US AQI, PM2.5, PM10, ozone, NO₂, SO₂ and CO for January 1–31 and November 27–December 27, 2026. All 93,744 point-hours had finite, nonnegative values for all seven variables. Availability at all 3,144 locations, daylight saving transitions and original publication times remain unverified.

Data came from [Open-Meteo Air Quality](https://open-meteo.com/en/docs/air-quality-api) using [Copernicus CAMS Global atmospheric composition forecasts](https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts), with `domains=cams_global` and `timezone=auto`. The underlying grid is approximately 45 km with three-hour steps. A returned hourly series at one point cannot establish the county's highest station reading.

## Input comparison

We tried the maximum of 24 hourly US AQI estimates per local date as a simple proxy. We compared it with the same day's [EPA AirData county AQI](https://aqs.epa.gov/aqsweb/airdata/download_files.html) for January only. The 49 exact GEOID matches yielded 1,519 pairs. The EPA file was used only for comparison and sample selection.

| Measure | Result |
| --- | ---: |
| Mean absolute difference | 13.13 AQI |
| Mean proxy minus EPA | +4.21 AQI |
| Exact category matches | 1,022 of 1,519 (67.3%) |
| EPA days above 100 also above 100 in the proxy | 0 of 7 |
| Proxy days above 100 | 13 |

This small winter sample favors locations with many reporting sites. Seven high days cannot establish national performance. These are input differences, not errors of the LightGBM forecasts.

## Model checks and gaps

Using January 31 as the only origin, the existing feature builder produced exact AQI lags through day 30 and complete 30-day counts. The frozen next-day model and direct model for leads 2–30 returned 1,890 finite estimates across 63 locations. No target observations entered inference. No weather fields, retraining or 2021–2025 testing were involved.

We left all 22 pollutant fields and both pollutant rolling means missing. Gridded concentrations in µg/m³ do not identify EPA PM2.5 methods 88101 and 88502, monitor coverage, gas mixing ratios or the required averaging durations. Numerical output with missing inputs does not verify equivalence.

Before any full validation, define and verify a daily AQI calculation, unit and duration mappings, time cutoffs and treatment of unsupported fields. Keep unsupported fields missing. The existing station-based validation ranges cannot transfer to this source. No integration or decision to replace station observations was made.

Local diagnostic files and response hashes are in the ignored `.aqi-validation/om-screen-20261228/` directory. No server route or frontend component reads them.
