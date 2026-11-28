# 2026 Open-Meteo evaluation

December 28, 2026. This study replays the **Future** configuration against EPA county AQI and checks whether modeled pollutant concentrations can stand in for the frozen model's monitor-derived fields. The [machine-readable results](meteo_validation_2026.json) include all scored leads, regions, states, source comparisons and input hashes.

LightGBM beat persistence and trailed county-month climatology at every lead. It issued zero forecasts above AQI 100. Future remains experimental.

## Forecast study

We selected every county or equivalent with an exact 2025 runtime GEOID match and a 2026 EPA AQI observation in the study's target window. We also retrieved one representative county point in each jurisdiction without matching observations. We joined by five-digit GEOID and exact target date. The EPA snapshot stops in early June and has uneven reporting by county and date. Historical boundary codes were excluded from the match when their geography did not agree. See the [EPA AirData download page](https://aqs.epa.gov/aqsweb/airdata/download_files.html).

All 814 requested locations returned complete histories for all 60 origins. Connecticut and Delaware contributed input checks only. The EPA snapshot used legacy county GEOIDs for the available Connecticut observations, and it had no Delaware county AQI.

The replay applies the same 31-day check as Future. Each complete local standard day contributes its maximum hourly US AQI at the representative county point. Origins range from January 31 through March 31, 2026. Targets range from February 2 through April 30, 2026. Leads 2–30 from the last completed history day correspond to the dashboard's 1–29 days ahead. The original frozen direct LightGBM supplies each lead. The replay scores the rounded AQI that residents see.

Persistence repeats the last complete day's modeled AQI. Climatology uses the existing county and target-month median from the direct model's 2000–2020 training years. Comparisons with climatology use the same targets for all three methods. The EPA observations are labels only. Archived CAMS responses were retrieved in December. Their original availability and revision status at the simulated cutoff are unknown. Forecasts for the same county and target can appear at several leads, so counts of forecasts and unique target county-days are different. See the [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api).

The replay also calculates TreeSHAP contributions on a deterministic sample of 64 scored forecasts at each of leads 2, 14 and 30. The JSON reports mean absolute contributions for every input at those leads. The contributions explain the fitted model's raw estimates on those rows.

## Accuracy results

The forecast scores cover **1,065,412 comparisons**, **50,991 distinct target county-days**, and **812 counties and equivalents in 49 jurisdictions**. On all labeled comparisons, LightGBM reached MAE **11.91**, RMSE **17.23** and R² **0.004**. The table uses the 1,050,835 comparisons where the training climatology was also available.

| Method | MAE | RMSE | R² | Hits above 100 | False alarms above 100 |
| --- | ---: | ---: | ---: | ---: | ---: |
| LightGBM | 11.85 | 17.19 | 0.004 | 0 / 4,665 | 0 |
| Persistence | 19.00 | 25.82 | −1.246 | 67 / 4,665 | 15,426 |
| Climatology | 10.87 | 16.50 | 0.082 | 0 / 4,665 | 0 |

The 4,665 high-AQI comparisons represent 207 distinct county-days. LightGBM missed all of them. The inputs already showed weak high-AQI agreement. Across 62,445 same-day source-to-EPA matches, the daily CAMS AQI proxy differed by 15.88 mean absolute AQI points and agreed with the EPA category for 38,081 days (61.0%). It also exceeded 100 on 18 of the 230 EPA days above 100 and on 581 other days.

| Census region | LightGBM MAE | Persistence MAE | Climatology MAE |
| --- | ---: | ---: | ---: |
| Midwest | 11.89 | 19.16 | 11.36 |
| Northeast | 9.69 | 22.09 | 9.26 |
| South | 11.42 | 17.39 | 10.38 |
| West | 13.79 | 20.32 | 12.08 |

The 30-day mean AQI had the largest mean absolute SHAP contribution at all three sampled leads, ranging from 4.27 to 4.74 AQI points. The seven-day PM2.5 mean was missing on every replay row. Its mean absolute contribution of 1.52–1.75 AQI points reflects the model's learned routing of missing values. The seven-day AQI mean was the third-largest contributor at each sampled lead.

The accuracy sample covers late winter and spring. Independent prospective accuracy, original data availability and summer performance remain unverified.

## Individual pollutants

The offline adapter generates county-point summaries for six pollutants while keeping averaging windows distinct.

| CAMS pollutant | Windows used in the comparison |
| --- | --- |
| PM2.5 | Hourly estimates and 24-hour mean, compared separately with EPA 88101 and 88502 |
| PM10 | 24-hour mean |
| Ozone | Eight-hour windows starting 07:00–16:00 local standard time |
| Nitrogen dioxide | Hourly estimates |
| Sulfur dioxide | Hourly estimates and nonoverlapping local three-hour blocks |
| Carbon monoxide | Hourly estimates and eight-hour averages assigned by their ending hour |

Each summary requires finite, nonnegative values for all 24 hours with the provider's declared mass units. CO eight-hour averages also require seven continuous hours before local midnight. Ozone windows finish by the cutoff, while the EPA 2015 ozone summary can use next-day hours. The provider's hourly series comes from an approximately 45 km grid with three-hour source steps. A single modeled grid point cannot provide a county-wide monitor maximum or identify what an individual station would have measured. See the [Open-Meteo source description](https://open-meteo.com/en/docs/air-quality-api) and [EPA AirData file formats](https://aqs.epa.gov/aqsweb/airdata/FileFormats.html).

For the diagnostic comparison, we joined same-day values with the corresponding EPA parameter and duration. The county mean averages the available monitor summaries, and the county peak is their highest reported daily maximum. We kept the two monitored PM2.5 methods distinct. We expressed gas measurements in nominal mass units at 25 °C and one atmosphere solely for this comparison. CAMS does not establish EPA PM10 reference conditions or equivalence to measurement and monitor QA procedures. See the [EPA unit conversion guidance](https://www3.epa.gov/ttnamti1/files/ambient/airtox/workbook/AirtoxWkbk4Preparingdataforanalysis.pdf#page=14).

The eight window combinations that use only the current day yielded 73,260 daily summaries each. The eight-hour CO protocol yielded 72,446 because January 1 lacked the seven prior hours. All nine combinations had summaries at every requested location.

| EPA parameter and duration | Matched county-days | Mean MAE (µg/m³) | Peak MAE (µg/m³) |
| --- | ---: | ---: | ---: |
| PM2.5 88101 · 1 hour | 40,683 | 3.72 | 9.00 |
| PM2.5 88101 · 24 hours | 41,763 | 3.71 | 3.82 |
| PM2.5 88502 · 1 hour | 8,557 | 4.14 | 10.11 |
| PM2.5 88502 · 24 hours | 8,485 | 4.11 | 4.25 |
| PM10 81102 · 24 hours | 17,950 | 10.34 | 12.90 |
| Ozone 44201 · 8 hours | 39,173 | 18.36 | 12.73 |
| NO₂ 42602 · 1 hour | 16,654 | 7.20 | 18.43 |
| SO₂ 42401 · 1 hour | 17,136 | 2.32 | 6.20 |
| SO₂ 42401 · 3 hours | 17,130 | 2.34 | 4.82 |
| CO 42101 · 1 hour | 9,244 | 130.56 | 351.13 |
| CO 42101 · 8 hours | 9,144 | 134.00 | 241.04 |

The pollutant comparison is offline. Future still leaves the 22 station pollutant fields and both station-based rolling means missing. Open-Meteo remains the sole running air quality source. The study involved no retraining, evaluation on 2021–2025 dates, transfer of old prediction intervals or deployment.
