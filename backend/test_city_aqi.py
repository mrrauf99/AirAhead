from datetime import datetime, timezone
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException

from backend import city_aqi


class CityAQITests(TestCase):
    def test_hourly_gaps_are_unavailable(self):
        now = datetime(2026, 12, 28, 16, 2, tzinfo=timezone.utc)
        center = city_aqi.hour_start(now)
        place = city_aqi.PLACES["los-angeles"]
        source = dict(
            latitude=place["latitude"], longitude=place["longitude"],
            hourly_units=dict(time="unixtime", us_aqi="USAQI",
                              **{name: "μg/m³" for name in city_aqi.POLLUTANTS}),
            hourly=dict(time=[center, center + 2 * 3600], us_aqi=[54, 72],
                        **{name: [6.1, None] for name in city_aqi.POLLUTANTS}),
        )
        response = city_aqi.parse(place, source, now)
        self.assertEqual(len(response["hours"]), 85)
        self.assertEqual([r["aqi"] for r in response["hours"][12:15]], [54, None, 72])
        self.assertEqual(response["hours"][14]["values"], [None] * 6)
        source["hourly"]["time"][1] = center
        with self.assertRaises(ValueError):
            city_aqi.parse(place, source, now)

    def test_failed_provider_and_unknown_city(self):
        with patch.dict(city_aqi._cache, {}, clear=True), patch.object(
            city_aqi, "fetch_hourly", side_effect=ValueError
        ) as fetch:
            for name, status in [("unknown", 404), ("los-angeles", 503), ("los-angeles", 503)]:
                with self.assertRaises(HTTPException) as error:
                    city_aqi.air_quality(name)
                self.assertEqual(error.exception.status_code, status)
            fetch.assert_called_once()
