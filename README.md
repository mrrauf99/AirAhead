# AirAhead · Hourly city and daily county AQI forecasts

Know your air before you step out.

AirAhead was previously named AirScope. Dated research and review records keep the earlier name.

**Hourly forecast** requests modeled US AQI and six pollutant concentrations for selected cities from [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api) and [Copernicus CAMS Global](https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts). The backend exposes `GET /api/city/air-quality?city=los-angeles`. Keep the [city catalog](backend/cities.json) with the frontend and backend. The series spans the last 12 hours, the current hour and the next 72 hours. The values represent a grid point near the city.

The hourly endpoint caches for up to 15 minutes within a UTC hour and waits 60 seconds before retrying a failed request. Missing readings remain unavailable. During an outage the hourly screen can display the last retrieved estimate for that city with its timestamp and hides the forecast timeline. The optional backend `OPEN_METEO_API_KEY` also applies to this endpoint.

All three views share the static skyline and theme. **County forecast** opens the daily LightGBM outlook. **Historical** opens the archive.

## County forecasts

AirAhead compares historical US AQI estimates with county observations from 2000 through 2025 across the 50 states and DC. **Future** shows experimental AirAhead LightGBM estimates nationwide using modeled Open-Meteo CAMS Global history. Both views display only AirAhead model estimates. Agency forecasts remain available separately through the API. No API keys are needed.

The earlier station-based [2026 experimental evaluation](reports/live_evaluation.md) explains the delayed preliminary inputs and the decision to require positive county R² after seeing the results. The models missed all 585 high-AQI comparisons in that sample. Follow official local alerts for health decisions.

**Historical demo.** AirAhead uses a frozen LightGBM regressor for retrospective forecasts. The Los Angeles County example uses data through June 20, 2023 to predict 83 AQI for June 21. The county recorded 100. Publication times are unverified, so these results assume measurements were available by local day-end.

## Run in development mode

Double-click `start.cmd` after setup to open [Hourly forecast](http://127.0.0.1:5173/). Choose **County forecast** to open [the daily outlook](http://127.0.0.1:5173/?view=future). The launcher starts FastAPI and Vite in one terminal and opens the browser after both are ready. Vite proxies API requests to port 8020. Uvicorn reloads Python changes in `backend` and `src`. The launcher needs no production build. Check [model status](http://127.0.0.1:8020/api/live/status) for readiness. Future fetches data when you select a county.

The [nationwide station study](reports/nationwide_coverage.json) documents the retired station-input configuration. The [Open-Meteo evaluation](reports/meteo_validation_2026.md) covers the running Future configuration and is summarized on Methodology. Before external distribution, review the provider terms below, configure HTTPS and request limits at the public edge, and verify capacity on the chosen host. No hosting has been provisioned.

Keep the launcher terminal open while using the app. Press Ctrl+C there to stop both services started by that session. If Windows asks to terminate the batch job, enter `Y`. Set `AIRAHEAD_NO_BROWSER=1` before launching to skip opening the browser. The earlier `AIRSCOPE_NO_BROWSER` name still works.

To serve the built app directly through FastAPI, use this command from the project root.

```powershell
.venv/Scripts/python.exe -m uvicorn backend.main:app --port 8020 --workers 1
```

Open the [historical county demo](http://127.0.0.1:8020/?view=historical). Select the county heading to search by county, state or GEOID. Choose a target date in 2000–2025. Next day uses the original model. Selecting 2–30 days switches to the direct research model. The issue date moves back by the selected lead. The first possible one-day comparison is January 2, 2000. Missing issue or target readings are shown independently. Keyboard users can focus the chart and inspect dates with the arrow keys.

The header links to Hourly forecast, County forecast, Historical, the AQI guide and Methodology. At 960 pixels and below, those links move into the hamburger menu. The footer groups Data sources and FAQ under Resources, and About and Privacy under Information. Data sources opens the Data Sources & Provenance section of Methodology, and the old `/data-sources` address redirects there. The county, date and history range stay selected while navigating between pages. Reloading resets them.

### Fresh setup

Use Python 3.12, Node 24 and uv. Restore `data/aqi_dataset.parquet`, `data/counties.parquet` and `data/live_geography.json`. Restore the selected [GCS artifact](https://storage.cloud.google.com/aqi_dataset_2000_2025/aqi/tuning/d3f503e7bc844e30bfb4d09273528c3e/LightGBM-tuned.txt) byte-for-byte as `models/aqi_next_day.txt`. The text model is excluded from Git. Keep the [combined model metadata](models/aqi_next_day_metadata.json) alongside it. The demo needs the local `release` section, so retain this file when restoring the model from GCS. Restore the [research artifact](#research-model) and its own metadata for horizons 2–30. Rebuild the lookup when upgrading from the two-year version. After setup the historical dashboard runs offline.

```powershell
uv venv --python 3.12
uv pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.\start.cmd
```

Vite proxies API requests to port 8020 and updates the development page as you edit the frontend. Rebuild after changes to refresh the bundled app.

The demo reads `data/counties.parquet`, the integrated AQI archive and the [frozen next-day release](#frozen-release). The county lookup stores five-digit string GEOIDs, state codes and UTF-8 names. Each identity has inclusive valid_from and valid_to dates. The 16 vintages are 2000, 2010 and 2012–2025. Documented county changes take effect between vintages. Other names carry forward until the next published vintage. Search intersects those identities with annual monitoring coverage, including 984 counties in 2022 and 975 in 2023. Model coordinates come from the local archive.

Run `python -m backend.gazetteers --rebuild` and restart FastAPI. The builder checks [uncompressed file hashes](backend/census_sha256.json) before replacing the lookup. To rebuild offline, keep the original uncompressed members in `data/` or the equivalent bytes in `data/census/YYYY.txt`. Source files are unnecessary at runtime.

### Deploy to Cloud Run

One service serves the React app and the API from the same origin, so the frontend keeps calling relative `/api/*` paths. The [Dockerfile](Dockerfile) builds `frontend/dist` with Node and copies it into the Python image. The three runtime data files and both models must be present locally, since Git does not carry them. Deploy from the project root and keep [.gcloudignore](.gcloudignore), or gcloud leaves those files out.

```powershell
docker build -t airahead:local .
docker run --rm -p 8080:8080 --cpus 1 --memory 1g airahead:local
```

Replace `SERVICE` and `REGION` with the existing service. The first command adds a revision that receives no traffic and prints a test URL. The second moves traffic to it after that URL checks out.

```powershell
gcloud run deploy SERVICE --source . --region REGION --no-traffic --tag candidate
gcloud run services update-traffic SERVICE --region REGION --to-latest
```

Set `OPEN_METEO_API_KEY` on the service to use the paid Open-Meteo endpoint. The serving code reads its data and models from the image and makes no Google Cloud Storage calls.

### Offline data restoration

The local `AQI-offline-data.zip` beside the workspace contains the sample CSV, Census sources, AirNow research snapshots and retired collector inputs. Extract it from the project root before an offline rebuild or study that requires those files. The ZIP restores them to their original paths under `data/`.

```powershell
Expand-Archive -LiteralPath ..\AQI-offline-data.zip -DestinationPath .
```

### Live geography setup

Restore the prepared `data/live_geography.json` for the live dashboard. It contains 2025 Census names, representative coordinates and an offline mapping of Connecticut stations. Historical geography is unchanged. To regenerate this file, supply the verified 2025 Gazetteer in `data/census/2025.txt`, the [Census TIGER/Line Connecticut subdivisions](https://www2.census.gov/geo/tiger/TIGER2025/COUSUB/tl_2025_09_cousub.zip) in `.aqi-validation/tl_2025_09_cousub.zip` and the [EPA AQS site listing](https://aqs.epa.gov/aqsweb/airdata/aqs_sites.zip) in `data/live/sites.zip`. The mapping packages are build tools only.

```powershell
uv run --no-project --with shapely --with pyshp backend/live_geography.py
```

The builder checks both Census hashes. It locates Connecticut stations inside planning regions using subdivision polygons. An unmapped station or a changed AQS location is excluded until the mapping is rebuilt. The application carries 2025 geography forward pending a new verified vintage.

### Experimental Future dashboard

Open [Future](http://127.0.0.1:8020/?view=future) and select a county and target date. The only dynamic air quality input is [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api) using Copernicus CAMS Global. Local Census geography supplies the lookup and coordinates. One point represents each county. The backend groups Unix hours into 31 complete local standard days through yesterday and uses the maximum hourly US AQI as a daily proxy. It discards current and future hours. Missing, duplicate or malformed hours withhold estimates.

The direct LightGBM model generates leads 2 through 30 from yesterday, giving tomorrow through 29 days ahead. Lead one is already today. Station-specific pollutant fields remain missing. The [2026 Open-Meteo replay](reports/meteo_validation_2026.md) documents the running configuration's retrospective accuracy and the separate pollutant comparison. All estimates remain experimental without station-derived intervals. The old collector and release are retained for offline research and are disconnected from Future.

The non-commercial demo needs no key. For a commercial subscription set OPEN_METEO_API_KEY in the backend process environment before launching. Never place keys in frontend settings. Check [terms and call limits](https://open-meteo.com/en/pricing) before deployment. Long histories can count as multiple calls. Each worker caches county responses for 30 minutes or until the next standard day, coalesces concurrent requests, and backs off 60 seconds after failures. Reload uses this cache. No nationwide polling or external fallback runs.

Keep the original model files and metadata, county and archive Parquets, built `frontend/dist/`, `reports/replay_errors.json` and [release](reports/live_release.json) with the serving code. Requests share an inference lock and single-threaded predictions. Historical DuckDB connections use one thread and a 96 MB limit. Live feature queries use 128 MB. See the [local resource measurements](reports/live_evaluation.md#local-resource-check). No weather, retraining, continuous accuracy monitoring or cloud deployment is involved.

### API and forecasts

The [local OpenAPI docs](http://127.0.0.1:8020/docs) describe the routes.

- `GET /api/live/status` reports model readiness and searchable jurisdictions. County data availability is checked on demand.
- `GET /api/live/counties` lists counties with on_demand=true. Legacy readiness and validation fields remain false or empty until a separate forecast request.
- `GET /api/live/forecast?geoid=22057` returns future dates for a county. Optional `horizon=9` selects the model lead counted from the last modeled day. Each estimate includes `validated`. Unvalidated estimates return null interval bounds, coverage and sample size. Known counties without enough data return an empty list with an explanation. Unknown GEOIDs return 404.
- `GET /api/live/evaluation` returns the saved national averages shown on Methodology. The summary is tied to the direct model checksum and describes the 2026 retrospective study.
- The former POST refresh endpoint is retired. Repeat the county forecast GET to reload.
- `/api/counties?target=2023-06-21&state=CA` filters the dated lookup. Legacy issue queries still work.
- `/api/availability?geoid=06037&year=2023&horizon=7` lists target dates with observations and usable issue readings.
- `/api/forecast?geoid=06037&target=2023-06-21&horizon=7` returns a retrospective comparison. Supply exactly one target or issue date. Horizon defaults to one.
- `/api/airnow/areas?q=02108` resolves a ZIP. Text and state searches are supported. `/api/airnow/forecast?area=Boston%20Metro&state=MA` returns only published future dates and a separate preliminary observation when available.

No API credentials or weather services are needed. The [AirNow FAQ](https://docs.airnowapi.org/faq) recommends bulk files for reporting-area lookup. AirAhead uses [reportingarea.dat](https://files.airnowtech.org/airnow/today/reportingarea.dat) and [cityzipcodes.csv](https://files.airnowtech.org/airnow/today/cityzipcodes.csv). Forecast coverage, issue frequency, numerical availability and horizons vary by agency. The files have no advertised unlimited-service guarantee. Respect rate limits and [AirNow exchange guidelines](https://docs.airnowapi.org/docs/DataUseGuidelines.pdf), including credit, partner notification and contact requirements before distribution. Optional [AirNow web services](https://docs.airnowapi.org/) have endpoint-specific key quotas. [AQS](https://aqs.epa.gov/aqsweb/documents/data_api.html) requires registration and has reporting delays. Neither keyed service is called.

The backend refreshes on demand, every 15 minutes for forecasts and daily for ZIP mappings per worker. Failed refreshes back off and delayed observations are labeled. Reports older than one hour and ZIP files over two days old are withheld. A lack of official forecasts never triggers a model fallback.

### Offline studies

The saved studies stay in `reports/`. The [Open-Meteo study](reports/meteo_validation_2026.md) uses only 2026 evaluation dates and scores the Future configuration with forecast leads 2–30. Its [full results](reports/meteo_validation_2026.json) include national, regional, state and lead metrics and checksums for the provider snapshots. The [station study](reports/live_evaluation.md) keeps its [per-lead results](reports/live_validation.json), [county scores](reports/live_county_scores.csv) and [real-data check](reports/live_smoke.json).

The scripts that produced them, and the private capture and replay commands, were removed from `backend/`. Git commit `f4aa98b` holds `backtest.py`, `score.py`, `replay.py`, `airnow_evaluation.py`, `validate_live.py`, `validate_meteo.py` and `meteo_pollutants.py`.

### Verification

Run the checks from the project root. The unrestricted backend suite invokes the models on 2021–2025 dates. To avoid that, use the scoped backend command below. The browser suite is safe to run whole: it answers those historical requests with fixtures, so only 2020 targets reach the model. After changing dependencies, run `npm.cmd --prefix frontend ci` for a clean installation and `npm.cmd --prefix frontend ls --all` to check the dependency tree.

```powershell
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
$archive = "test_release_preserves_original_tuning_manifest", "test_categories", "test_geography", "test_lookup_preserves_renames_and_gaps", "test_model_unavailable_preserves_observations", "test_calendar_windows", "test_input_and_artifact_validation", "test_clipping_and_half_up", "test_prediction_history_uses_exact_origins_and_keeps_gaps" | ForEach-Object { "backend.test_archive.ArchiveTests.$_" }
.venv/Scripts/python.exe -m unittest backend.test_city_aqi backend.test_meteo backend.test_live backend.test_modes.AirNowTests backend.test_modes.HistoricalTests.test_boundaries_and_coverage $archive
$env:LIVE_SMOKE='1'
npm.cmd --prefix frontend test
```

Oxlint 1.99.0 checks the application, tests and Vite and Playwright configurations. [The lint configuration](frontend/.oxlintrc.json) keeps the nine rules from the previous ESLint setup as errors, including both React Hooks checks. Strict TypeScript checks unused locals and parameters.

The browser tests use installed Chrome and start an isolated API on port 8019. Build first so FastAPI serves the current bundle. The tests cover county search by keyboard, retry after an archive error, and the historical label and next-day dates during a pending request. They also check that the app rejects forecasts marked nonhistorical. Project-local Playwright and Chrome DevTools MCP servers are configured in `.codex/config.toml` and use the dependencies installed by the frontend.

The previous frontend migration passed a clean install, all nine lint rules across 19 files, strict type checking, the production build, 11 backend tests and 18 Chrome tests. The Los Angeles example retained its June 20, 2023 issue date, June 21 target, prediction of 83 and observation of 100.

### Frontend

[App](frontend/src/App.tsx) keeps the county, target date, horizon, forecast area and history range across page changes. [County search](frontend/src/CountySearch.tsx) handles text matching and keyboard focus. [Archive controls](frontend/src/ArchiveControls.tsx), the [forecast](frontend/src/Forecast.tsx) and [history chart](frontend/src/History.tsx) share [local calendar helpers](frontend/src/dates.ts). Dashboard styles live in `style.css` and shared navigation and reading pages use `site.css`.

The React 19 app uses Tailwind CSS 4 through Vite. It builds its reading pages from [pages.json](frontend/src/pages.json). The calendar loads when opened.

The screens are drawn in the [AirAhead Figma file](https://www.figma.com/design/GOrW0NsT2FaoNwDQbkfdKR/AirAhead). `design/AirAhead.fig` is a local copy of the earlier design until a new copy is saved from Figma.

## Dataset sources

The project combines daily air quality observations from the US Environmental Protection Agency (EPA) with county geography from the US Census Bureau. The agencies publish the raw files separately. The cleaned county-day table is a project dataset.

1. **County AQI.** On the [EPA AirData download page](https://aqs.epa.gov/aqsweb/airdata/download_files.html), go to **Air Quality Index** and select **Daily AQI by County** for each year from 2000 through 2025. The 26 archives follow the pattern `daily_aqi_by_county_YEAR.zip`. These records provide the observed AQI used for training and evaluation.
2. **Pollutant measurements.** On the same [EPA AirData page](https://aqs.epa.gov/aqsweb/airdata/download_files.html), go to **Daily Summary Data**. Select the seven parameter codes below for each of the same 26 years. The 182 archives follow the pattern `daily_CODE_YEAR.zip`. Keep sample durations distinct when aggregating monitor readings to county-day means and maxima.
3. **Monitoring sites.** Use **Site Listing** under **Site and Monitor Descriptions** on [EPA AirData](https://aqs.epa.gov/aqsweb/airdata/download_files.html) for site metadata.
4. **County names and geography.** On the [Census Gazetteer Files page](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html), select the national county files for 2000, 2010, and each year from 2012 through 2025. These 16 vintages provide county identifiers, names, and representative coordinates. Use the geography appropriate to the observation date and retain historical GEOIDs.

| Pollutant | EPA parameter codes | Sample durations in the cleaned data |
| --- | --- | --- |
| Fine particulate matter (PM2.5) | 88101, 88502 | 1 and 24 hours for each code |
| Particulate matter (PM10) | 81102 | 24 hours |
| Ozone (O₃) | 44201 | 8 hours |
| Nitrogen dioxide (NO₂) | 42602 | 1 hour |
| Sulfur dioxide (SO₂) | 42401 | 1 and 3 hours |
| Carbon monoxide (CO) | 42101 | 1 and 8 hours |

## Using the cleaned data

See the [archive checks and EPA reconciliation](reports/aqi_model_evaluation.md#archive-checks).

The primary Parquet contains **8,061,388 data rows and 39 columns**. Data files are excluded from Git, so a fresh clone requires a separate copy of the cleaned data or a rebuild from the sources above.

- `data/aqi_dataset.parquet` is the complete local dataset. The historical demo reads only the original AQI, pollutant and geography fields.
- `data/aqi_dataset_sample.csv` contains 1,328 rows with all 39 columns. It includes one county-day with weather per state and year, including DC, and two extra high-AQI examples. In Excel, use **Data → From Text/CSV** and set `geoid` to Text before loading to preserve leading zeros.

Each row represents one GEOID and date. The seven core fields are `geoid`, `date`, `aqi`, `state`, `latitude`, `longitude`, and `is_mobile`. The next 22 columns contain 11 pairs of pollutant means and maxima. The final ten columns contain weather estimates. Empty CSV fields represent missing values.

County names come from the Census lookup. Preserve missing geography for affected Connecticut records in 2022–2025. EPA GEOID `23901` represents a mobile Maine ferry and is excluded from county search.

The ten archival weather columns are excluded from both models. The [evaluation report](reports/aqi_model_evaluation.md#preparation-and-weather) summarizes their coverage. Use the original integrated Parquet for setup. Its SHA-256 is `620e44fbc294d2c4fca480152a4deeddc987dc4c80799af1987fe720e21f7b39`.

## Research model

The [executed notebook](models/aqi_model.ipynb) records the 1 to 30 day study, including its feature definitions, training code and saved outputs. Its original cell headers describe generation tools used during development. The app reserves horizon one for the next-day release. Both issue and target must fall in 2021–2025 to enter the research test cohort. The 2020 selection model was subsequently refitted, so 2020 examples are in-sample. Both models have 45 inputs. The demo includes `geo_missing` and the research model includes `forecast_horizon`.

- The [model metadata](models/aqi_1_to_30_days_metadata.json) preserves the input order, selected parameters, source generations, tuning run ID and checksums. To restore the model, copy `aqi_model.txt` from `gs://aqi_dataset_2000_2025/aqi/training/phase2/bc923a18fbc84af2a5fafbd2759deef0/` to `models/aqi_1_to_30_days.txt` and verify the SHA-256.
- The [metrics](reports/aqi_1_to_30_days_metrics.json) cover validation and testing by lead, year, state and region. The [feature importance table](reports/aqi_1_to_30_days_feature_importance.csv) includes gain, split count and mean absolute SHAP contributions.
- The original notebook reads tuning inputs from `gs://aqi_dataset_2000_2025/aqi/tuning/phase1/8af7ced0fff140ce8088056a31a4137e/`. Reproducing that run requires access to the pinned cloud objects. Local setup requires no cloud training or tuning outputs beyond the downloaded release.

To reconstruct the original research manifest, replace `model_file` with the value of `source_model_file`, remove `source_model_file`, restore `blocks.validation_2020` from the metrics as the top-level `validation_2020` field and serialize with the notebook's `encoded` function. The original SHA-256 is `4f44d99ddce56138d70e7994abe41a8942e04b7dcf13adbb05d773483ede7a37`.

## Released next-day forecast design

At the end of local day *t*, predict AQI for the same GEOID on *t + 1*. If the next calendar day is missing, skip that training example. Use only observations available at issuance, accounting for reporting delays. Weather observations, forecasts, and weather-derived features are excluded.

| Target dates | Purpose |
| --- | --- |
| 2000–2021 | Train models and fit preprocessing |
| 2022–2023 | Validate and tune models |
| 2024–2025 | Evaluate frozen models |

## Frozen release

The historical demo serves the 1,598-tree LightGBM model from tuning run `d3f503e7bc844e30bfb4d09273528c3e`. It used 2022 for early stopping and achieved 8.868737 MAE on 2023 targets.

- The [demo metadata](models/aqi_next_day_metadata.json) supplies the 45 ordered feature names, shared float32 dtype and fitted configuration under `models.LightGBM-tuned.parameters`. Its file field refers to the original GCS name.
- The embedded `release` section binds the local filename and SHA-256 to the model version, preprocessing rules, final metrics and evaluation manifest. [Inference](src/next_day_inference.py) validates the file and schema once per API process and checks names, shape and dtype on each call. A missing model leaves observations accessible. An incompatible artifact prevents startup. There is no fallback predictor.
- [Feature engineering](src/next_day_features.py) uses bounded, cached county histories. Exact lags span 1, 2, 3, 7, 14 and 30 calendar days. Seven- and 30-day windows include issue day, use sample standard deviation and skip null observations. Pollutant durations stay distinct. Missing values remain NaN. Only calendar inputs use the target date. No target reading is required for inference.
- [FastAPI](backend/main.py) delegates to the [archive service](backend/archive.py), which clips predictions at zero through the inference service and rounds half up once for display, category and guidance. The next day's observation is looked up separately. The [example endpoint](http://127.0.0.1:8020/api/forecast?geoid=06037&issue=2023-06-20) includes both dates, `historical`, `method`, `model_version` and `unavailable`.

See the [model evaluation](reports/aqi_model_evaluation.md) for validation, final performance, missed peaks and both baselines.

The React 19 frontend uses separate FastAPI response types for experimental and historical LightGBM estimates. Category definitions follow [EPA AQI Basics](https://www.airnow.gov/aqi/aqi-basics/). General guidance links to [AirNow activity guides](https://www.airnow.gov/publications/activity-guides-publications/) for pollutant-specific information.

See [AGENTS.md](AGENTS.md) for the model evaluation plan and development rules.
