# Historical AQI model evaluation

## Next-day demo

The [demo metadata](../models/aqi_next_day_metadata.json) identifies the 1,598-tree model selected by tuning run `d3f503e7bc844e30bfb4d09273528c3e` after comparison run `379fceee83b54eca81458d00133511cb`. Training covered 2000 through 2021. Early stopping used 2022 targets and the 2023 MAE was 8.868737.

### Recorded 2024–2025 results

The saved evaluation `3bf612b83153423cb9f41436ff6894c9` covered 634,857 county-days. The table below preserves both baselines from the original evaluation. The selected model’s six-decimal scores come from the supplied final summary. Regression metrics use unrounded predictions.

| Forecast | MAE | RMSE | R² | Recall above 100 | Precision | Missed days |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| LightGBM | 8.051746 | 13.579457 | 0.519863 | 21.54% | 70.40% | 5,517 |
| Persistence | 9.2961 | 16.1822 | 0.3182 | 40.23% | 40.23% | 4,203 |
| Climatology | 11.7083 | 17.7979 | 0.1752 | 11.97% | 55.10% | 6,190 |

LightGBM reduced numerical error against both baselines, but detected only 1,515 of 7,032 high-AQI days. This limits its use for alerts. Publication timestamps and real-time measurement availability still require verification before operational use.

## Research model selection

Trial 35 achieved MAE 10.5249 against 14.2350 for persistence, a 26.06% reduction. The retrospective comparison weighted all 30 leads equally across expanding folds in 2015, 2017 and 2019. Of 50 trials, 23 completed all folds and 27 were pruned. The [research metadata](../models/aqi_1_to_30_days_metadata.json) records the selected parameters and tuning run `8af7ced0fff140ce8088056a31a4137e`.

## 1 to 30 day research model

The research model predicts 1 to 30 days ahead. Its test period and eligible examples differ from the demo's. Compare each model with its own baselines.

**Decision.** The 1–30 day model is suitable for retrospective numerical comparisons. Keep it out of live use and alerting. Historical release times are unverified and high-AQI detection is weak.

The [executed notebook](../models/aqi_model.ipynb) records run `bc923a18fbc84af2a5fafbd2759deef0` under `gs://aqi_dataset_2000_2025/aqi/training/phase2/`. All eight files passed SHA-256 verification before consolidation. The model at `models/aqi_1_to_30_days.txt` has SHA-256 `33bb820d79f85af46ad85e8454ddd3f104c2218b3fb70c1dd129a3843c696746`. The [metadata](../models/aqi_1_to_30_days_metadata.json) and [evaluation](aqi_1_to_30_days_metrics.json) agree on the model and run. Only the evaluation file stores the full 2020 validation block locally. The model loaded with 45 ordered features, 1,528 trees and the regression_l1 objective. A single-origin smoke test produced 30 finite estimates with additive SHAP contributions checked at lead one.

The [evaluation JSON](aqi_1_to_30_days_metrics.json) contains the horizon, year, state and region breakdowns for both splits. All 528 rows from the four CSV exports matched those records. [Feature importance](aqi_1_to_30_days_feature_importance.csv) includes gain, split count and mean absolute SHAP contributions.

Trial 35 supplied the settings. Fitting through 2019 used 5,707,208 assigned pairs. Early stopping used 299,155 assigned 2020 pairs. Exhaustive 2020 validation covered 8,975,690 pairs with equal-lead MAE 10.6210. The final fit through 2020 used 6,018,126 pairs. The test block contains 46,715,300 eligible 2021–2025 county, issue date and lead combinations. The same target can appear at multiple leads. Both dates must be in the block and missing target dates are skipped.

### Frozen historical test

| Method | Equal-lead MAE | Pooled MAE | RMSE | R² | Recall above 100 | Precision above 100 |
|---|---:|---:|---:|---:|---:|---:|
| LightGBM | 10.718 | 10.715 | 20.242 | 0.235 | 8.13% | 67.00% |
| Persistence | 14.463 | 14.456 | 27.174 | −0.379 | 19.02% | 18.98% |
| Monthly climatology | 11.881 | 11.881 | 21.378 | 0.146 | 9.97% | 55.89% |

Equal-lead MAE improved 25.89% against persistence and 9.79% against climatology. LightGBM achieved lower pooled MAE than both baselines in each year, Census region and jurisdiction, and at every lead. The 30-day and 7-day AQI means had the largest mean absolute SHAP contributions in the 1,500-row historical test sample. These contributions describe model behavior, not causes.

| Lead | LightGBM MAE | Persistence MAE | Climatology MAE | LightGBM recall above 100 |
|---|---:|---:|---:|---:|
| 1 | 8.670 | 9.597 | 11.846 | 20.12% |
| 3 | 10.385 | 13.423 | 11.859 | 9.84% |
| 7 | 10.642 | 14.274 | 11.859 | 8.38% |
| 14 | 10.790 | 14.642 | 11.872 | 7.66% |
| 30 | 11.052 | 15.252 | 11.922 | 6.21% |

### High-AQI limitation

After display rounding the model missed 590,079 of 642,307 pairs above 100 and all 2,834 pairs above 500. For observed AQI above 100, model MAE rose to 74.10 versus 68.21 for persistence. At lead one it detected 4,329 of 21,519 cases versus 43.14% recall for persistence.

| Census region | Overall model MAE | Detected above 100 | Observed above 100 | Recall |
|---|---:|---:|---:|---:|
| Northeast | 9.988 | 47 | 51,562 | 0.091% |
| Midwest | 11.299 | 145 | 145,155 | 0.100% |
| South | 9.912 | 82 | 101,814 | 0.081% |
| West | 11.585 | 51,954 | 343,776 | 15.113% |

Do not use these estimates to decide whether outdoor activity is safe. A historical demonstration must distinguish predicted and observed values and disclose missed peaks. Before operational deployment, verify cutoff times and provisional data against the [inference contract](#issue-time-availability). Develop any separate high-event model on development data and evaluate it on independent, previously unseen data. Do not tune on these frozen results.

## Archive checks

The 2000 to 2025 archive contains 8,061,388 unique county-days. The EPA comparison matched all county AQI values and all 22 pollutant fields, including their 120,821,874 missing cells. Missing values account for 38.44% of the archive. Preserve them and keep sample durations distinct. Excluding the 698 mobile ferry records leaves 7,581,353 exact next-day pairs before model-specific eligibility rules.

All 671 values above 500 matched EPA daily data. The highest was 22,897 in Inyo County on May 2, 2001. Its PM10 monitor-year was uncertified and incomplete. Keep the observed values. The EPA review flagged 364 days for review because annual completeness was N or certification was neither certified nor exempt. The weather diagnostic used the 306 flags before 2020 only for scoring. Annual flags cannot establish the validity of individual samples.

## Preparation and weather

The [direct model contract](../models/aqi_1_to_30_days_metadata.json) and [executed notebook](../models/aqi_model.ipynb) define eligibility and the 45 predictors. The development check excludes 698 mobile days and 132 records for retired GEOID 02280 from June 1, 2008. Of 6,442,574 days, 6,441,744 remain. Exact matches within historical boundaries yield 171,198,140 pairs through 2019 and 9,328,337 in 2020.

The weather archive matched 8,060,645 county-days, leaving 743 unmatched. The standalone archive contained 8,448,684 rows. In a separate 2017 and 2019 diagnostic, mean equal-lead MAE was 10.2828 with core predictors, 10.2649 with same-day weather and 10.2754 with lagged weather. The gains were small and availability at issuance could not be verified. Both frozen models exclude weather.

## Issue-time availability

The December 28, 2026 review found no verified source for complete, equivalent county observations by local day-end. On June 1, July 1, September 1 and November 1 of 2019, the maximum AirNow daily site AQI per county matched EPA exactly on 1,663 of 3,164 overlapping county-days. Differences exceeded 10 points on 314 days. This comparison measures input disagreement. The archived files cannot establish what was available at midnight.

Keep estimates retrospective. For any future replay, verify county identity, boundary period, time zone, observation intervals, release times, receipt times and revisions. Use the 31 calendar dates ending on the issue day. Withhold estimates if issue-day county AQI is missing, late or incompatible. Preserve unavailable optional fields as missing. Use unflagged or event-inclusive site summaries, average site means equally and take the maximum of site maxima for each pollutant and duration. Only the horizon and target calendar features vary across leads. Verify parity and latency privately before considering operational use.

## Application replay

The dashboard uses the next-day release at lead one and the research release for leads 2–30. The direct model computes each lead from the original issue history. No recursive forecasts or weather fields enter the features. Split labels reflect each model's own fitting period. In-sample predictions, including the direct model's 2020 refit year, cannot demonstrate generalization. Predictions crossing from 2020 into 2021 fall outside the direct model's original test cohort.

The [local next-day replay](next_day_replay.json) uses exact county and calendar joins, separate observations through issue day and unrounded clipped predictions. It reproduced 2023 MAE 8.868737 and the published 2024–2025 LightGBM and persistence scores at their reported precision. Of the 634,857 test pairs, 5,173 lack geography for public search. The 629,684 matched pairs scored MAE 8.0395, RMSE 13.5621 and R² 0.5211. Both cohorts retain the original observed AQI, including extreme values.

The original next-day climatology implementation is absent from the local release. The new replay computes monthly medians on eligible training days, using county and boundary period first, then state and national medians. This yields 11.6734 MAE, 17.7538 RMSE and 0.1793 R² versus the recorded 11.7083, 17.7979 and 0.1752. Keep both results separate. The original direct-model notebook defines this monthly baseline explicitly.

The [direct replay](direct_replay.json) reproduced all 46,715,300 eligible pairs across 2021–2025. The regression and high-event measures agreed with the original model and both baselines by horizon, year, Census region and overall. The sampled mean absolute SHAP values matched the saved notebook within 0.00001. The subset with mapped geography contained 46,408,705 pairs with MAE 10.7082, RMSE 20.2461 and R² 0.2358.

The displayed error for a single case uses the absolute difference between the rounded estimate and actual observation. Aggregate scores and [empirical absolute-error percentiles](replay_errors.json) use unrounded values. Half of next-day errors fell within 5.41 points and 90% within 17.72. At 30 days the corresponding values were 7.82 and 23.10. These are historical summaries pooled across counties. They cannot establish location-specific prediction intervals. High-pollution cases and provisional inputs can have much larger errors.

## Reporting-area forecast sample

The [AirNow sample results](airnow_replay.json) use 72 [dated files](https://files.airnowtech.org/) and the [reporting-area specification](https://docs.airnowapi.org/docs/ReportingAreaFactSheet.pdf). Target dates were the 15th of each month in 2025. For each lead, select forecast records in the issue day's archive with matching issue and target dates. Compare with the following day's preliminary daily records for the identical area, state, pollutant and target date. Do not fill missing numerical forecasts from categories. Agency forecasts are disseminated unchanged in Future mode.

| Lead | Published | Matched | Numeric | MAE | RMSE | R² | Category agreement |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 11,517 | 5,591 | 3,471 | 10.344 | 14.830 | 0.518 | 81.5% |
| 2 | 6,481 | 3,046 | 1,258 | 10.739 | 14.966 | 0.209 | 79.2% |
| 3 | 5,494 | 2,258 | 919 | 11.782 | 16.192 | 0.105 | 75.3% |
| 4 | 2,217 | 1,474 | 678 | 13.263 | 17.778 | −0.003 | 73.7% |
| 5 | 1,838 | 1,251 | 645 | 13.136 | 17.539 | 0.012 | 78.7% |

These rates cover matched records only. The sparse monthly sample, changing agency participation, category-only forecasts and few high events limit generalization. Preliminary observations may be revised. Longer leads have limited numerical skill in this sample. The agency and county cohorts differ in geography, pollutant aggregation, issue time and coverage. Their scores cannot establish which system is more accurate.

The private capture check on December 28, 2026 found seven preliminary site, pollutant, duration and unit combinations for Los Angeles County in the captured file. It withheld inference because there was no compatible county-day measurement. This is a check of the rejection path. A prospective series with verifiable release times, receipt times, station membership, geography, QA and equivalent county aggregation is still needed to evaluate live model performance.
