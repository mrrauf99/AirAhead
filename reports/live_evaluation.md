# AirScope experimental county forecasts

Local check on December 28, 2026. No deployment, retraining or continuous scoring.

## Nationwide experimental availability

The initial study below identifies which estimates qualify for numerical ranges. The subsequent nationwide release also displays **unvalidated, low-confidence** estimates wherever sufficient observations exist. The initial results and screening decisions are unchanged. No model testing on 2021–2025 was repeated.

The [December 28 coverage check](nationwide_coverage.json) used December 26 observations. All 3,144 US counties and equivalents were searchable. The 610 eligible locations included every state and DC, with 28 future dates each. Of the 17,080 estimated county-days, 21 retained matching evidence and 17,059 were unvalidated. Future observations were unavailable, so this is a check of execution and coverage only. Availability fluctuates, especially where few monitors report.

The latest completed day and 25 of 30 recent dates are required. Complete groups take priority. When strict coverage is insufficient, the collector removes conflicting site and parameter records and uses the remaining compatible measurements. This affected 98 eligible locations. Rejected readings never supply a value. Such estimates can miss the highest pollutant or site. A partial history, changed roster or missing EPA annual match disqualifies the interval. All estimates remain experimental.

The national lookup uses 2025 Census Gazetteer coordinates. All 967 locations in the previous lookup matched exactly. Connecticut uses [Census planning regions](https://www2.census.gov/geo/pdfs/reference/ct_county_equiv_change.pdf) in the live dashboard. The offline builder matched 36 EPA site locations to [2025 Census subdivision polygons](https://www2.census.gov/geo/tiger/TIGER2025/COUSUB/tl_2025_09_cousub.zip). Seven regions had sufficient current observations. No historical boundaries or missing observations were backfilled.

With the production launcher, one local worker handled one HTTP request per state and DC, returning 1,428 estimates in 3.21 seconds and using 2.22 CPU seconds during those requests. Peak working set was 175,480,832 bytes (167.4 MiB). These measurements used cached input files and sequential requests. They do not predict peak public traffic or cold network startup.

## Release decision

The saved [historical evaluation](aqi_model_evaluation.md) reports national scores. It does not specify county acceptance thresholds. We used the saved next-day test scores at lead 1 and the [direct replay](direct_replay.json) at each other lead as benchmarks. No model was re-evaluated or tested on 2021–2025 for this work.

The initial rule required each county to reach the national R² for its lead. **Zero of 1,691 county and lead combinations passed all checks.** National R² includes variation between counties. Within one county over a short period, the observed variance can be much smaller.

After seeing those results, we changed the rule to **county R² greater than zero** with user approval. All other checks stayed fixed. We applied the revised rule to the saved scores. The resulting 42 combinations cover 19 counties. These are selected estimates. Their reported accuracy and interval coverage may be optimistic because the same verification sample informed the release decision. An independent future sample is needed for an unbiased assessment.

Of the 42 combinations, 15 are lead 1. Only seven counties have any longer leads. Daily summaries arrive too late for lead 1 to be a future target. The server suppresses every target on or before the local issuance date. Exact station coverage can shrink the validated set further. On December 28, four counties had 21 upcoming estimates with ranges. The nearest validated date was January 4, 2027 in Lafourche Parish, Louisiana.

**Do not use these estimates for alerts or decisions about outdoor activity.** Across the full verification sample, all 585 comparisons with AQI above 100 were missed after display rounding. A day may recur at multiple leads. These are comparisons, not distinct events. Consult [AirNow](https://www.airnow.gov/) and local authorities for current conditions and alerts.

## Data and timing

- The [AirNow daily specification](https://docs.airnowapi.org/docs/DailyDataFactSheet.pdf) describes preliminary site readings, local standard time and revisions. We used 150 dated files from January 1 through May 30, 2026. All passed the final revision time filter. The collector accepts a file for day t only when Last-Modified falls in the last ten minutes before 00:00 UTC on t + 2, including that endpoint. The expected revision is around 23:50 UTC on t + 1. This is an application check based on observed file timestamps. It is not an agency guarantee of finality.
- The collector uses the completed file dated two UTC calendar days before the check, with 30 preceding dates. It verifies release ≤ receipt ≤ check ≤ issuance, keeps file hashes and timestamps, and never incorporates the current partial day. An update becomes usable only after the full batch is processed. Local issuance is the actual request time at the station standard offset. The model origin is the observation date. Model lead counts from that origin. Days ahead counts from issuance. The original zero-delay contract remains unverified.
- The [EPA AirData](https://aqs.epa.gov/aqsweb/airdata/download_files.html) AQS site listing supplies state, county, site number, active interval, coordinates and standard offset. We require a nine-digit identifier matching the full US identifier, coordinates within 0.01° on each axis and one offset per county. County search and coordinates use the last mapped 2025 county identity, restricted by recent EPA monitoring and the observed site roster. This is a carry-forward assumption. New boundaries and new sites require review. The ferry, unmatched geography and ambiguous inputs remain excluded.
- We compare reported subindices with [EPA Table 6](https://document.airnow.gov/technical-assistance-document-for-the-reporting-of-daily-air-quailty.pdf#page=19) using the reported concentration and duration. We reject mismatches, incompatible units and ambiguous duplicate site parameters. The preliminary county proxy is the highest eligible reported site AQI. Missing one-hour ozone and daily sulfur dioxide indices are not substituted. This proxy does not establish equivalence to EPA county AQI.
- Only an eight-hour ozone maximum in ppb can supply the model's ozone maximum in ppm. A daily peak cannot supply a mean. PM2.5 lacks the needed parameter distinction, PM10 reference conditions are uncertain and CO durations can conflict. Unsupported fields remain null. The original DuckDB windows and calendar arithmetic build the 45 ordered float32 inputs with native missingness, exact lags and no weather. Both frozen models retain their checksums and original metadata.

## 2026 replay

The station files yielded 94,011 preliminary county-days. Calibration origins started January 31, with targets strictly before April 1. Verification origins ran from April 1 through May 30. Labels came only from the matching county and exact target date in EPA's 2026 daily county file. EPA coverage thins in April and May. No missing dates were filled. The files were retrieved later, so historical receipt times, measurement QA and as-of registry availability are unverified. This retrospective comparison cannot establish prospective accuracy.

We fixed the most frequent station and parameter roster and standard offset during calibration. An origin needed at least 25 readings in the trailing 30 days. We required 30 calibration matches to EPA with proxy MAE at most three points. These screening choices left 37,082 potential origins across 362 counties. The final scored subset required at least 30 calibration and 30 verification pairs for each county and lead. It covered 79 counties and 74,274 verification comparisons. The geography, sample sizes and proxy tolerance are implementation choices.

The model must meet or improve the corresponding historical MAE and RMSE, beat both baseline MAEs on the same sample, meet the R² rule and achieve at least 90% interval coverage. Persistence uses the preliminary origin AQI. Monthly climatology uses training-period county medians within the boundary period, through 2021 for the next-day model and 2020 for the direct model. Regression scores use unrounded predictions. Absolute errors on displayed values determine the interval radius at rank ceil(0.90 × (n + 1)) in sorted calibration errors. The interval is symmetric with a floor of zero. Coverage is the proportion of later EPA observations inside it.

| Model lead | Pairs | MAE | RMSE | R² | Persistence MAE | Climatology MAE | Coverage |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4,304 | 8.329 | 11.783 | 0.319 | 9.480 | 10.648 | 84.5% |
| 2 | 4,093 | 9.424 | 13.341 | 0.146 | 11.641 | 10.758 | 85.4% |
| 3 | 3,804 | 9.858 | 14.007 | 0.107 | 12.981 | 10.992 | 84.7% |
| 7 | 3,234 | 10.229 | 14.359 | 0.107 | 13.930 | 11.108 | 84.0% |
| 14 | 2,629 | 10.934 | 15.331 | 0.081 | 13.604 | 11.941 | 82.6% |
| 30 | 427 | 13.976 | 19.498 | 0.007 | 15.466 | 13.375 | 69.8% |

These are preselection results. Overall empirical coverage was 81.4% against a nominal 90%. At lead 30 the model lost to climatology. Differences in available counties prevent a direct comparison of lead difficulty.

- [Per-lead scores and input hashes](live_validation.json) include both baselines, high-event statistics and the original national benchmark.
- [County scores](live_county_scores.csv) preserve the initial national screening decision in the passed column. Read GEOIDs as strings.
- [Experimental release](live_release.json) contains the final county decisions, horizon-specific intervals, station membership and model hashes. This is the only additional report the serving process needs.
- [Real observation check](live_smoke.json) used 16,113 preliminary county-days ending December 26. All 504 qualifying origins yielded finite estimates at all 30 leads, including a diagnostic lead 1. This tests execution and schema compatibility only. It does not grant public coverage or validate future outcomes.

## Local resource check

One local Uvicorn worker serving the built frontend, with both models loaded and cached observation files, handled 100 sequential HTTP requests rotating across four available counties. These produced 525 estimates in 4.59 seconds wall time and 2.19 worker CPU seconds. Startup through first available results took 11.87 seconds including polling and 10.59 worker CPU seconds. Peak Windows working set was 168,394,752 bytes (160.6 MiB). Windows peak paged memory was 517,222,400 bytes. These are local observations, not a guarantee for a cloud machine or concurrent traffic.

The archive takes 293.4 MB, the models and metadata 40.8 MB, the local Python environment 223.3 MB, the built frontend under 1 MB and the current observation cache 17.8 MB. Allow extra space for Python, the OS, temporary files and updates. The serving process does not need development dependencies, the notebook, validation snapshots or prediction checkpoints. No machine was provisioned.
