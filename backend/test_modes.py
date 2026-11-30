from datetime import date, datetime, timedelta, timezone
from unittest import TestCase
from unittest.mock import patch
from urllib.error import HTTPError

import numpy as np
from fastapi import HTTPException

from backend import airnow
from backend.archive import counties, crosses_boundary, readings, split, PARQUET
from backend.main import coverage, forecast, direct
from src.next_day_features import county_archive, for_horizon
from src.next_day_inference import DIRECT_FEATURES


class HistoricalTests(TestCase):
    def test_targets(self):
        for year, label in [
            (2000, "training"),
            (2021, "training"),
            (2022, "early_stopping"),
            (2023, "validation"),
            (2024, "test"),
            (2025, "test"),
        ]:
            row = forecast("06037", target=date(year, 12, 31))
            self.assertEqual(row["split"], label)
            self.assertEqual(row["issue"], date(year, 12, 30))
            self.assertTrue(row["historical"] and row["retrospective"])
        first = forecast("06037", target=date(2000, 1, 1))
        self.assertIsNone(first["predicted"])
        self.assertIsNone(first["absolute_error"])
        self.assertEqual(first["unavailable"], "missing_issue")
        with self.assertRaises(HTTPException):
            forecast("06037", date(2023, 1, 1), date(2023, 1, 2))
        self.assertEqual(split(date(2020, 1, 1), date(2020, 1, 4), 3), "training_refit")
        self.assertEqual(split(date(2020, 12, 31), date(2021, 1, 3), 3), "outside_test")

    def test_all_direct_leads_and_future_independence(self):
        day = date(2023, 6, 14)
        names, rows = readings("06037", day.year)
        _, past = county_archive(PARQUET, "06037", day, day)
        for h in range(1, 31):
            target = day + timedelta(days=h)
            cols, matrix = for_horizon(names, rows[day][None, :], [target], h)
            _, truncated = for_horizon(names, past[day][None, :], [target], h)
            np.testing.assert_array_equal(matrix, truncated)
            self.assertEqual(cols, DIRECT_FEATURES)
            self.assertEqual(matrix.dtype, np.float32)
            self.assertEqual(matrix[0, -1], h)
            self.assertEqual(matrix[0, 5], target.isoweekday())
            self.assertTrue(np.isfinite(direct.predict(cols, matrix)[0]))
        self.assertEqual(forecast("06037", target=date(2023, 6, 21), horizon=7)["absolute_error"], 29)
        with self.assertRaises(ValueError):
            direct.predict(names, matrix)

    def test_boundaries_and_coverage(self):
        self.assertTrue(crosses_boundary("08001", date(2001, 11, 14), date(2001, 11, 15)))
        self.assertNotIn("02280", counties(2008, date(2008, 6, 1)))
        self.assertFalse(any(code.startswith("09") for code in counties(2025)))
        self.assertTrue(any(code.startswith("09") for code in counties(2021)))
        dates = coverage("48167", 2023, 1)
        self.assertIn(date(2023, 6, 20), dates["predictable"])
        self.assertNotIn(date(2023, 6, 20), dates["observed"])
        self.assertNotIn(date(2023, 6, 23), dates["predictable"])
        self.assertIn(date(2023, 6, 23), dates["observed"])


class AirNowTests(TestCase):
    def test_category_only_and_exact_dates(self):
        # Published example format, with the numeric field removed for the null case.
        raw = b"05/28/19|06/01/19||PDT|4|F|Y|Sacramento|CA|38.5670|-121.4670|OZONE||Moderate|No||Sacramento Metro. AQMD"
        rows = airnow.reports(raw)["Sacramento", "CA"]
        values, current = airnow.select(rows, datetime(2019, 6, 1, 6, tzinfo=timezone.utc))
        self.assertIsNone(values[0]["aqi"])
        self.assertIsNone(current)
        self.assertFalse(airnow.select(rows, datetime(2019, 6, 1, 7, tzinfo=timezone.utc))[0])
        self.assertEqual(
            airnow.zipcodes(b"Boston Metro|MA|02108|42|-71")["02108"], {("Boston Metro", "MA")}
        )
        with self.assertRaises(ValueError):
            airnow.reports(b"broken")

    def test_rate_limited_and_expired(self):
        feed = airnow.Feed(
            "reportingarea.dat", airnow.reports, timedelta(minutes=15), timedelta(hours=1)
        )
        now = airnow.utc()
        feed.snapshot = airnow.Snapshot(
            {}, now - timedelta(minutes=25), now - timedelta(minutes=20), {}
        )
        error = HTTPError(feed.url, 429, "wait", {"Retry-After": "120"}, None)
        with patch("backend.airnow.urlopen", side_effect=error) as get:
            self.assertTrue(feed.get()[1])
            self.assertGreaterEqual(feed.retry_at, now + timedelta(seconds=120))
            feed.get()
            feed.snapshot.updated = now - timedelta(hours=2)
            with self.assertRaises(HTTPException):
                feed.get()
            get.assert_called_once()
