import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from backend import live, observations
from backend.archive import DAY, category
from backend.main import model, direct
from src.next_day_features import for_horizon
from src.next_day_inference import FEATURES, DIRECT_FEATURES


DAY0 = date(2026, 12, 26)
NOW = datetime(2026, 12, 28, 15, tzinfo=timezone.utc)
STAMP = datetime(2026, 12, 27, 23, 50, 40, tzinfo=timezone.utc)
CODE = "01003"
SITE = CODE + "0010"
LINE = b"12/26/26|010030010|Station|OZONE-8HR|PPB|54|8|Agency|50|1|30|-87|840010030010\r\n"


def parse(raw):
    return list(observations.aggregate(raw, DAY0, {SITE: (date.min, date.max, -6, 30, -87)},
                                       {CODE: (30, -87)}))


class ObservationTests(TestCase):
    def test_mapping_units_breakpoints_and_bad_sites(self):
        self.assertEqual(parse(LINE)[0][4:7], (50, 0.054, -6))
        for change in (LINE + LINE, LINE.replace(b"PPB", b"PPM"), LINE.replace(b"840", b"124"),
                       LINE.replace(b"|8|", b"|1|"), LINE.replace(b"|50|", b"|51|"),
                       LINE.replace(b"|30|", b"|34|"), LINE.replace(b"|54|", b"|nan|"),
                       LINE.replace(b"12/26", b"12/27")):
            self.assertFalse(parse(change))
        for concentration, index in [(0, 0), (9, 50), (9.1, 51), (35.4, 100), (35.5, 101),
                                     (55.5, 151), (125.5, 201), (225.5, 301), (325.4, 500)]:
            self.assertTrue(observations.consistent("PM2.5-24hr", "UG/M3", "24", concentration, index))

    def test_history_ignores_later_values_and_preserves_gaps(self):
        sample = parse(LINE)[0]
        rows = [(CODE, DAY0 - i * DAY, *sample[2:4], i, *sample[5:]) for i in (30, 3, 1, 0)]
        _, names, matrix = observations.features(rows)
        _, _, extended = observations.features(rows + [(CODE, DAY0 + DAY, *sample[2:])])
        np.testing.assert_array_equal(matrix, extended[:-1])
        self.assertEqual(names, FEATURES)
        self.assertEqual(matrix.dtype, np.float32)
        row = dict(zip(names, matrix[-1]))
        self.assertEqual(row["aqi_lag_30"], 30)
        self.assertEqual(row["aqi_count_7"], 3)
        self.assertTrue(np.isnan(row["aqi_lag_2"]))
        self.assertTrue(np.isnan(row["o3_8h_mean"]))
        self.assertEqual(row["pollutants_missing"], 21)
        for h in range(2, 31):
            target = DAY0 + h * DAY
            columns, x = for_horizon(names, matrix[-1:], [target], h)
            self.assertEqual(columns, DIRECT_FEATURES)
            self.assertEqual(x[0, -1], h)
            self.assertEqual(x[0, 5], target.isoweekday())

    def test_cache_integrity_and_refresh_coalescing(self):
        with TemporaryDirectory() as temp, patch("backend.observations.urlopen") as get:
            path = Path(temp) / "day.dat"
            response = get.return_value.__enter__.return_value
            response.read.return_value = LINE
            response.headers = {"Last-Modified": "Sun, 27 Dec 2026 23:50:40 GMT"}
            with patch("backend.observations.utc", return_value=NOW):
                for _ in range(2):
                    observations.fetch("https://example.org/day.dat", path, DAY)
                get.assert_called_once()
                path.write_bytes(b"broken")
                observations.fetch("https://example.org/day.dat", path, DAY)
                self.assertEqual(get.call_count, 2)
                self.assertEqual(json.loads(path.with_suffix(".json").read_text())["sha256"],
                                 hashlib.sha256(LINE).hexdigest())
        service = live.LiveService()
        self.assertTrue(service.request())
        self.assertFalse(service.request())

    def test_saved_release_matches_county_rule_and_model_hashes(self):
        import csv
        reports = live.MANIFEST.parent
        summary = json.loads((reports / "live_validation.json").read_text())
        allowed = live.validated()
        self.assertTrue(allowed)
        expected = set()
        with (reports / "live_county_scores.csv").open(newline="") as source:
            for r in csv.DictReader(source):
                h = r["horizon"]
                b = summary["leads"][h]["benchmark"]
                mae = float(r["lightgbm_mae"])
                if (float(r["lightgbm_r2"] or 0) > 0 and mae <= b["mae"]
                        and float(r["lightgbm_rmse"]) <= b["rmse"]
                        and mae < min(float(r["climatology_mae"]), float(r["persistence_mae"]))
                        and float(r["coverage"]) >= 0.9 and float(r["proxy_mae"]) <= 3
                        and min(int(r["calibration"]), int(r["verification"])) >= 30):
                    expected.add((r["geoid"], h))
                    self.assertEqual(allowed[r["geoid"]]["leads"][h]["radius"], int(r["radius"]))
        self.assertEqual(expected, {(g, h) for g, c in allowed.items() for h in c["leads"]})

    def test_background_collection_and_cooldown(self):
        service = live.LiveService()
        started = live.Event()
        with patch("backend.live.collect", side_effect=lambda *_: started.set()) as collect:
            service.start()
            try:
                self.assertTrue(started.wait(3))
                self.assertFalse(service.request())
            finally:
                service.close()
            collect.assert_called_once()
            self.assertFalse(service.thread.is_alive())

    @patch("backend.live.utc", return_value=NOW)
    def test_fresh_future_leads_and_validation_labels(self, _):
        service = live.LiveService()
        service.rules = {CODE: dict(offset=-6, sites=SITE + "/OZONE-8HR", leads={
            str(h): dict(radius=10, coverage=0.91, pairs=40) for h in (1, 2, 3)
        })}
        _, _, vector = observations.features(parse(LINE))
        sample = live.Inputs(vector, -6, SITE + "/OZONE-8HR", False, True)
        service.batch = live.Batch(DAY0, STAMP, NOW, NOW, {CODE: sample})
        result = service.forecast(CODE, model, direct)
        self.assertFalse(result["historical"])
        self.assertEqual(len(result["forecasts"]), 28)
        f = result["forecasts"][0]
        self.assertTrue(f["validated"])
        self.assertEqual(f["upper"], f["predicted"] + 10)
        self.assertEqual((f["target"], f["horizon"], f["days_ahead"]), (DAY0 + 3 * DAY, 3, 1))
        self.assertEqual(f["category"], category(f["predicted"]))
        self.assertIsNone(service.forecast("23901", model, direct))
        self.assertFalse(service.forecast(CODE, model, direct, 2)["forecasts"])
        unverified = service.forecast(CODE, model, direct, 4)["forecasts"][0]
        self.assertFalse(unverified["validated"])
        self.assertTrue(all(unverified[k] is None for k in ("pairs", "coverage", "lower", "upper")))
        self.assertEqual(unverified, result["forecasts"][1])
        self.assertFalse(service.calibration(CODE, live.Inputs(vector, -6, sample.sites, True, True)))
        self.assertFalse(service.calibration(CODE, live.Inputs(vector, -6, "other", False, True)))
        service.rules.clear()
        self.assertFalse(service.forecast(CODE, model, direct, 3)["forecasts"][0]["validated"])
        self.assertFalse(service.forecast(CODE, model, None)["forecasts"])
        for checked in (NOW + DAY, NOW - timedelta(hours=3)):
            service.batch = live.Batch(DAY0, STAMP, checked, checked, {CODE: sample})
            self.assertEqual(service.forecast(CODE, model, direct)["unavailable"], "stale")
        service.batch = live.Batch(DAY0, STAMP, NOW, NOW, {})
        self.assertEqual(service.forecast(CODE, model, direct)["unavailable"], "inputs")

    def test_nationwide_search_and_ct_identity(self):
        places = {p["geoid"]: p for p in live.LiveService().lookup()}
        self.assertEqual(len(places), 3144)
        self.assertEqual({p["state"] for p in places.values()}, live.STATES)
        self.assertFalse(any(p["ready"] for p in places.values()))
        self.assertNotIn("09001", places)
        self.assertNotIn("23901", places)
        self.assertEqual(places["11001"]["state"], "DC")
        site = "090010010"
        code, lat, lon = live.geography_index()["connecticut"][site]
        self.assertEqual(code, "09120")
        self.assertEqual(places[code]["name"], "Greater Bridgeport Planning Region")
        line = LINE.replace(SITE.encode(), site.encode()).replace(
            b"|30|-87|", f"|{lat}|{lon}|".encode())
        args = (line, DAY0, {site: (date.min, date.max, -5, lat, lon)}, {code: (lat, lon)})
        self.assertFalse(list(observations.aggregate(*args)))
        mapped = list(observations.aggregate(*args, connecticut=live.geography_index()["connecticut"]))
        self.assertEqual(mapped[0][0], code)

    def test_partial_groups_exclude_conflicting_measurements(self):
        mixed = LINE + LINE.replace(b"OZONE-8HR", b"CO-8hr").replace(b"|8|", b"|1|")
        self.assertFalse(parse(mixed))
        partial = set()
        rows = list(observations.aggregate(mixed, DAY0, {SITE: (date.min, date.max, -6, 30, -87)},
                                            {CODE: (30, -87)}, partial=partial))
        self.assertEqual(rows, parse(LINE))
        self.assertEqual(partial, {CODE})
