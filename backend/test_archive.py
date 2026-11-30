import hashlib
import json
import unittest
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import duckdb
import numpy as np
from fastapi import HTTPException

from backend.archive import PARQUET, category, counties, estimate, readings
from backend.gazetteers import build_lookup
from backend.main import forecast, model
from src.next_day_features import county_archive
from src.next_day_inference import AQIModel, FEATURES, METADATA


class ArchiveTests(unittest.TestCase):
    def test_release_preserves_original_tuning_manifest(self):
        original = METADATA.copy()
        release = original.pop("release")
        self.assertIn(release["model_version"], release["source"])
        self.assertEqual(hashlib.sha256(json.dumps(original, indent=2).encode()).hexdigest(),
                         "9134ebc3a2fb44c53dc18469c59ae05e0a2805d4f4d83c106f06c4f0631053bc")

    def test_categories(self):
        self.assertIsNone(category(None))
        for i, (low, high) in enumerate([(0,50), (51,100), (101,150),
                                         (151,200), (201,300), (301,501)]):
            self.assertEqual(category(low), i)
            self.assertEqual(category(high), i)

    def test_geography(self):
        for year, expected in ((2022, 984), (2023, 975)):
            places = counties(year)
            self.assertEqual(len(places), expected)
            self.assertEqual(places['35013']['name'], 'Doña Ana County')
            self.assertEqual(places['01003']['state'], 'AL')
            self.assertEqual(places['11001']['state'], 'DC')
            self.assertNotIn('23901', places)
            self.assertFalse(any(key.startswith('09') for key in places))
            washington = {c['state'] for c in places.values() if c['name'] == 'Washington County'}
            self.assertTrue({'AR','GA'} <= washington)
        self.assertIn('08029', counties(2022))
        self.assertNotIn('08029', counties(2023))

    def test_lookup_preserves_renames_and_gaps(self):
        with TemporaryDirectory() as tmp:
            data = Path(tmp)
            hashes = {}
            for year in range(2022, 2026):
                rows = ["USPS\tGEOID\tNAME", "AL\t01001\t" + ("Old" if year < 2024 else "New")]
                if year != 2024:
                    rows.append("NM\t35013\tDoña Ana County")
                raw = ("\n".join(rows) + "\n").encode()
                (data / f"{year}_Gaz_counties_national.txt").write_bytes(raw)
                hashes[year] = hashlib.sha256(raw).hexdigest()
            with patch("backend.gazetteers.SOURCES", hashes):
                build_lookup(data)
                output = data / "counties.parquet"
                with duckdb.connect() as db:
                    result = db.execute("SELECT geoid,state,name,first_year,last_year FROM read_parquet(?) ORDER BY geoid, first_year",
                                        [str(output)]).fetchall()
                self.assertEqual(result, [
                    ("01001", "AL", "Old", 2022, 2023),
                    ("01001", "AL", "New", 2024, 2025),
                    ("35013", "NM", "Doña Ana County", 2022, 2023),
                    ("35013", "NM", "Doña Ana County", 2025, 2025),
                ])
                original = output.read_bytes()
                (data / "2023_Gaz_counties_national.txt").write_bytes(b"incomplete")
                with self.assertRaisesRegex(ValueError, "checksum"):
                    build_lookup(data)
                self.assertEqual(output.read_bytes(), original)

    def test_dates_and_no_lookahead(self):
        for issue, expected in [(date(2022,12,31),43), (date(2023,6,20),83), (date(2023,12,30),62)]:
            result = forecast('06037',issue)
            self.assertTrue(result['historical'])
            self.assertEqual(result['method'], 'lightgbm')
            self.assertEqual(result['target'],issue + timedelta(days=1))
            self.assertEqual(result['predicted'], expected)
            self.assertEqual(result['category'], category(expected))
            self.assertEqual([v['date'] for v in result['history']],
                             [issue - timedelta(days=i) for i in reversed(range(30))])
        for issue in (date(1999,12,31),date(2025,12,31),date(2026,1,1)):
            with self.assertRaises(HTTPException):
                forecast('06037',issue)

    def test_galveston_gap(self):
        result = forecast('48167',date(2023,6,19))
        self.assertEqual(result['predicted'],61)
        self.assertIsNone(result['observed'])
        result = forecast('48167',date(2023,6,22))
        self.assertIsNotNone(result['observed'])
        self.assertIsNone(result['predicted'])
        self.assertIsNone(result['category'])
        self.assertEqual([v['aqi'] for v in result['history'][-4:]], [67,None,None,None])

    def test_model_unavailable_preserves_observations(self):
        with patch('backend.main.model', None):
            result = forecast('06037', date(2023, 6, 20))
        self.assertEqual(result['unavailable'], 'missing_model')
        self.assertTrue(result['historical'])
        self.assertIsNone(result['predicted'])
        self.assertIsNone(result['category'])
        self.assertEqual(result['observed'], 100)

    def test_historical_inference(self):
        self.assertEqual(model.booster.num_trees(), 1598)
        self.assertEqual(model.booster.num_feature(), 45)
        self.assertEqual(model.booster.params['objective'], 'regression_l1')
        issue = date(2023, 6, 20)
        names, la = readings('06037', 2023)
        _, baldwin = readings('01003', 2023)
        matrix = np.stack([la[issue], baldwin[issue]])
        self.assertEqual(names, FEATURES)
        self.assertEqual(matrix.dtype, np.float32)
        self.assertEqual(matrix[1, names.index('pollutants_missing')], 16)
        self.assertEqual(np.isnan(matrix[1, 9:31]).sum(), 16)
        np.testing.assert_allclose(model.predict(names, matrix), [83.316248, 44.236459], atol=1e-5)
        # Excluding all rows after issuance must leave every predictor unchanged.
        _, truncated = county_archive(PARQUET, '06037', issue, issue)
        np.testing.assert_array_equal(truncated[issue], la[issue])

    def test_calendar_windows(self):
        names, rows = readings('48167', 2023)
        row = dict(zip(names, rows[date(2023, 6, 23)]))
        for lag in [1, 2, 3]:
            self.assertTrue(np.isnan(row[f'aqi_lag_{lag}']))
        self.assertEqual(row['aqi_lag_7'], 61)
        self.assertEqual(row['aqi_count_7'], 4)
        self.assertEqual(row['aqi_count_30'], 27)
        self.assertEqual(row['aqi_mean_7'], 45.75)
        self.assertAlmostEqual(float(row['aqi_std_7']), 29.556442, places=5)
        self.assertAlmostEqual(float(row['ozone_mean_7']), 0.013226, places=7)
        self.assertAlmostEqual(float(row['pm25_mean_7']), 13.933333, places=5)
        _, la = readings('06037', 2023)
        self.assertEqual(readings('06037', 2022)[1][date(2022, 1, 1)][names.index('aqi_lag_30')], 124)
        new_year = dict(zip(names, la[date(2022, 12, 31)]))
        self.assertEqual(new_year['target_month'], 1)
        self.assertEqual(new_year['target_weekday'], 7)
        self.assertAlmostEqual(new_year['season_sin'], np.sin(2 * np.pi / 365.25))

    def test_input_and_artifact_validation(self):
        with self.assertRaisesRegex(ValueError, 'checksum'):
            AQIModel(path=Path(__file__))
        names, rows = readings('06037', 2023)
        x = rows[date(2023, 6, 20)][None, :]
        with self.assertRaises(TypeError):
            model.predict(names, x.astype(np.float64))
        with self.assertRaises(ValueError):
            model.predict(names[::-1], x[:, ::-1])
        for invalid in (x[0], x[:, :-1], x[:0], np.full_like(x, np.inf), np.full_like(x, np.nan)):
            with self.assertRaises(ValueError):
                model.predict(names, invalid)

    def test_clipping_and_half_up(self):
        with patch.object(model.booster, 'predict', return_value=np.array([-1.0, 501.0])):
            np.testing.assert_array_equal(model.predict(FEATURES, np.zeros((2, 45), np.float32)),
                                          [0.0, 501.0])
        with patch.object(model.booster, 'predict', side_effect=lambda matrix, **_: np.full(len(matrix), 100.5)):
            result = forecast('06037', date(2020, 6, 20))
        self.assertEqual((result['predicted'], result['category']), (101, 2))

    def test_prediction_history_uses_exact_origins_and_keeps_gaps(self):
        county = {"geoid": "06037", "name": "Los Angeles County", "state": "CA"}
        rows = {date(2020, 1, day): np.full(len(FEATURES), aqi, dtype=np.float32)
                for day, aqi in [(3, 40), (5, 60), (6, 80), (9, 100)]}
        fake = Mock()
        fake.predict.side_effect = lambda _, matrix: matrix[:, 0]
        with (
            patch("backend.archive.readings", return_value=(FEATURES, rows)),
            patch("backend.archive.annual", side_effect=lambda year: [
                ("06037", county["name"], "CA", date(year, 1, 1), date(year, 12, 31))
            ]),
        ):
            result = estimate(county, date(2020, 1, 6), fake, horizon=3)

        self.assertEqual(result["predicted_history"][-4:], [
            {"date": date(2020, 1, 5), "aqi": None},
            {"date": date(2020, 1, 6), "aqi": 40},
            {"date": date(2020, 1, 7), "aqi": None},
            {"date": date(2020, 1, 8), "aqi": 60},
        ])
        self.assertEqual(result["history"][-1]["date"], date(2020, 1, 6))
        self.assertEqual((result["predicted"], result["observed"]), (80, 100))
        fake.predict.assert_called_once()
        np.testing.assert_array_equal(fake.predict.call_args.args[1][:, -1], [3, 3, 3])
