# County input comparison, December 28, 2026

Keep the current county inputs. This retrospective screening does not qualify either replacement for live use. The separate hourly city demo was excluded.

## Method

We reused the [63-point sample](open_meteo_compatibility.md) and compared [Open-Meteo CAMS Global](https://open-meteo.com/en/docs/air-quality-api) with [NASA GEOS-CF v2 analysis](https://gmao.gsfc.nasa.gov/gmao-products/geos-cf/data-access_geos-cf/). We matched each county point to its grid location. For NASA we used the nearest quarter-degree node and the hourly aqc PM2.5 and PM10 series at 35% relative humidity. Both providers report mass in µg/m³. Their aerosol definitions and time sampling may differ.

We averaged 24 hourly values per January local standard day, truncated PM2.5 to tenths and PM10 to integers, applied the project's EPA breakpoints and took the higher subindex. This partial index omits gases. It cannot represent every pollutant or monitor in the EPA county maximum. No unsupported monitor-specific features were filled. No weather variables entered the models.

One origin, January 31, supplied 31 days of history. Both frozen models used the same 45-column contracts, with pollutant statistics left missing. We scored unrounded outputs at leads 1–30 against available exact GEOID and target-date EPA labels from February 1 through March 2. Persistence repeats that source's January 31 index. We could not verify publication at the original cutoff, so these are retrospective diagnostics only.

## Broader Open-Meteo check

All 63 points had complete PM histories. Two independent calculations agreed on all 1,953 daily indices. Against 1,519 January labels, input MAE was 14.83 and category agreement was 71.7%. All seven EPA days above 100 were missed, with six false alarms.

Across 1,466 labeled forecasts, model MAE was 15.72, RMSE 20.48 and R² −0.404. Persistence MAE was 15.58. The models missed all 13 targets above 100. This sample cannot be compared directly with a smaller NASA subset.

## Matched results

NASA OPeNDAP returned HTTP 504 on month-long requests and some shorter retries. Only Los Angeles County had all 31 local days for both sources. Harris County had 22 complete local days with EPA matches, giving input MAE 15.41 for Open-Meteo and 21.00 for NASA. We excluded Harris from forecast scoring and did not impute gaps.

| Los Angeles County | Open-Meteo | NASA |
| --- | ---: | ---: |
| January input MAE | 17.00 | 34.23 |
| Forecast MAE across 30 targets | 13.89 | 38.14 |
| Forecast RMSE | 21.21 | 42.22 |
| Forecast R² | −0.360 | −4.391 |
| Persistence MAE | 16.47 | 35.73 |
| Correct category | 21/30 | 7/30 |
| Hits above 100 | 0/1 | 0/1 |

Open-Meteo led in this limited comparison. Neither source has demonstrated nationwide suitability. Gas unit conversion, duration equivalence, original availability, service capacity and costs at scale remain unverified. No paid plan was used. Do not transfer the existing station calibration.

The retired NASA inputs and paired diagnostics are in `AQI-NASA-comparison.zip` beside the workspace. The Open-Meteo-only diagnostics remain in `.aqi-validation/om-full.json`. Both result files preserve per-lead metrics and matching targets. The running county forecast uses Open-Meteo alone, as described in the [2026 evaluation](meteo_validation_2026.md).
