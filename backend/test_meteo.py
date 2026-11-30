"""Offline synthetic 2026 checks for CAMS inputs and the county endpoint."""
from datetime import datetime, timezone, timedelta
from unittest import TestCase
from unittest.mock import patch

from backend import meteo, main, schemas


class CountyOutlookTests(TestCase):
    def setUp(self):
        self.now = datetime(2026, 7, 12, 19, tzinfo=timezone.utc)
        self.place = main.geography_index()["counties"]["06037"]
        end = self.now.replace(hour=8)
        self.raw = dict(timezone="America/Los_Angeles", utc_offset_seconds=-7 * 3600,
                        latitude=self.place["latitude"], longitude=self.place["longitude"],
                        hourly_units=dict(time="unixtime", us_aqi="USAQI"),
                        hourly=dict(time=[int((end + timedelta(hours=i)).timestamp())
                                          for i in range(-744, 1)],
                                    us_aqi=[35] * 743 + [51, 499]))

    def test_standard_midnight_and_hour_integrity(self):
        rows, through, offset = meteo._daily(self.place, self.now, self.raw)
        self.assertEqual((len(rows), str(through), offset, rows[-1][4]), (31, "2026-07-11", -8, 51))
        self.raw["hourly"]["time"][1] -= 3600
        with self.assertRaises(ValueError):
            meteo._daily(self.place, self.now, self.raw)

    def test_single_source_and_future_dates(self):
        history = (*meteo._daily(self.place, self.now, self.raw), self.now)
        with patch("backend.outlook.utc", return_value=self.now), patch(
                "backend.meteo.history", return_value=history):
            data = schemas.Experimental(**main.experimental("06037"))
            self.assertEqual(data.source, "open_meteo_cams_global")
            self.assertEqual([f.days_ahead for f in data.forecasts], list(range(1, 30)))
            self.assertTrue(all(f.target == data.issue + timedelta(days=f.days_ahead)
                                and not f.validated and f.lower is None for f in data.forecasts))
            self.assertEqual(main.experimental("06037", 1)["unavailable"], "horizon")
            self.assertEqual(len(main.experimental("06037", 30)["forecasts"]), 1)

    def test_no_fallback_on_error(self):
        with patch("backend.meteo.history", side_effect=ValueError):
            response = schemas.Experimental(**main.experimental("06037"))
            self.assertEqual(response.unavailable, "stale")
            self.assertEqual(response.forecasts, [])

    def test_no_missing_hours_or_repeated_failed_requests(self):
        self.raw["hourly"]["us_aqi"][100] = None
        with patch.dict(meteo._cache, {}, clear=True), patch.object(
                meteo, "_fetch", return_value=self.raw) as fetch:
            for _ in range(2):
                with self.assertRaises(ValueError):
                    meteo.history(self.place, self.now)
            fetch.assert_called_once()
