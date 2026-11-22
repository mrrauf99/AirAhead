"""Build the demo's dated county lookup from the original Census Gazetteers."""

import argparse
import csv
import json
from datetime import date, timedelta
import hashlib
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

import duckdb

SOURCES = {
    int(k): v for k, v in json.loads(Path(__file__).with_name("census_sha256.json").read_text()).items()
}
BASE = "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/"
# Effective dates can precede the next published Gazetteer.
CHANGES = {
    "2001-07-01": (("51560",), (), 2010),
    "2001-11-15": ((), ("08014",), 2010),
    "2007-06-20": (("02232",), ("02105", "02230"), 2010),
    "2008-05-19": (("02201",), ("02198",), 2010),
    "2008-06-01": (("02280",), ("02195", "02275"), 2010),
    "2011-01-01": ((), ("22059",), 2012),
    "2013-01-03": ((), ("02195",), 2014),
    "2013-07-01": (("51515",), (), 2014),
    "2015-05-01": (("46113",), ("46102",), 2015),
    "2015-07-01": (("02270",), ("02158",), 2015),
    "2019-01-02": (("02261",), ("02063", "02066"), 2020),
}


def source_rows(year, data):
    stem = {2000: "county2k", 2010: "Gaz_counties_national"}.get(year, f"{year}_Gaz_counties_national")
    path = data / f"{stem}.txt"
    if not path.exists():
        path = data / "census" / f"{year}.txt"
    if path.exists():
        raw = path.read_bytes()
    else:
        folder = "" if year <= 2010 else f"{year}_Gazetteer/"
        with urlopen(f"{BASE}{folder}{stem}.zip", timeout=60) as response:
            with ZipFile(BytesIO(response.read())) as archive:
                raw = archive.read(stem + ".txt")
    if hashlib.sha256(raw).hexdigest() != SOURCES[year]:
        raise ValueError(f"Unexpected Census checksum for {year}")
    lines = raw.decode("latin1" if year < 2018 else "utf-8").splitlines()
    if year == 2000:
        records = [(r[2:7], r[7:73].strip(), r[:2]) for r in lines]
    else:
        rows = csv.DictReader(lines, delimiter="|" if "|" in lines[0] else "\t")
        records = [(r["GEOID"], r["NAME"].strip(), r["USPS"]) for r in rows]
    result = {k: (name, state) for k, name, state in records}
    if len(result) != len(records):
        raise ValueError(f"Duplicate GEOID in {year}")
    return result


def spans(vintages):
    changes = {
        date.fromisoformat(k): v
        for k, v in CHANGES.items()
        if v[2] in vintages and int(k[:4]) >= min(vintages)
    }
    active = {}
    current = {}
    end = date(max(vintages) + 1, 1, 1)
    for day in sorted({date(y, 1, 1) for y in vintages} | set(changes) | {end}):
        if day == end:
            current = {}
        elif day.month == day.day == 1 and day.year in vintages:
            current = vintages[day.year].copy()
            if day.year == 2015 and 2014 in vintages:
                for old, new in [("46113", "46102"), ("02270", "02158")]:
                    current.pop(new)
                    current[old] = vintages[2014][old]
        if day in changes:
            removed, added, year = changes[day]
            for key in removed:
                current.pop(key, None)
            for key in added:
                current[key] = vintages[year][key]
        for key, (identity, start) in list(active.items()):
            if current.get(key) != identity:
                yield key, *identity, start, day - timedelta(days=1)
                del active[key]
        for key, identity in current.items():
            active.setdefault(key, (identity, day))


def build_lookup(data: Path) -> None:
    data.mkdir(parents=True, exist_ok=True)
    vintages = {year: source_rows(year, data) for year in SOURCES}
    with TemporaryDirectory(dir=data) as tmp:
        output = Path(tmp) / "counties.parquet"
        with duckdb.connect() as db:
            db.execute("""
                CREATE TABLE names (
                  geoid VARCHAR CHECK (regexp_full_match(geoid,'[0-9]{5}')),
                  name VARCHAR NOT NULL,state VARCHAR NOT NULL,
                  valid_from DATE,valid_to DATE, PRIMARY KEY(geoid,valid_from))
            """)
            db.executemany("INSERT INTO names VALUES (?,?,?,?,?)", list(spans(vintages)))
            db.execute(
                """
                COPY (SELECT geoid,state,name,year(valid_from) first_year,year(valid_to) last_year,
                             valid_from,valid_to FROM names ORDER BY geoid,valid_from)
                TO ? (FORMAT PARQUET,COMPRESSION ZSTD)
            """,
                [str(output)],
            )
        output.replace(data / output.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", action="store_true", help="Replace the existing county lookup")
    args = parser.parse_args()
    data = Path(__file__).resolve().parents[1] / "data"
    if args.rebuild or not (data / "counties.parquet").is_file():
        build_lookup(data)
