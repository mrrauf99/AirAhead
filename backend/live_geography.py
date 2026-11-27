"""Offline only. Build the live county index without altering the historical lookup.

Run from the project root with uv run --no-project --with shapely --with pyshp
backend/live_geography.py after restoring the verified inputs described in README.
"""

import csv
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

import shapefile
from shapely.geometry import Point, shape

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
TIGER = ROOT / ".aqi-validation" / "tl_2025_09_cousub.zip"
TIGER_HASH = "2a30bc276de4d69ae94d92c87881ff85905f5a16680af485c0e15a253c5d6ed1"


def build():
    census = (DATA / "census/2025.txt").read_bytes()
    hashes = json.loads(Path(__file__).with_name("census_sha256.json").read_text())
    if hashlib.sha256(census).hexdigest() != hashes["2025"]:
        raise ValueError("Unexpected 2025 Gazetteer")
    places = {}
    for row in csv.DictReader(census.decode("utf-8").splitlines(), delimiter="|"):
        if row["USPS"] == "PR":
            continue
        places[row["GEOID"]] = dict(
            geoid=row["GEOID"], name=row["NAME"].strip(), state=row["USPS"],
            latitude=float(row["INTPTLAT"]), longitude=float(row["INTPTLONG"]),
        )
    if len({p["state"] for p in places.values()}) != 51:
        raise ValueError("Expected 50 states and DC")

    # Legacy EPA county prefixes do not identify Connecticut planning regions.
    if hashlib.sha256(TIGER.read_bytes()).hexdigest() != TIGER_HASH:
        raise ValueError("Unexpected Connecticut county subdivision file")
    with shapefile.Reader(str(TIGER)) as reader:
        polygons = [(r.record.STATEFP + r.record.COUNTYFP, shape(r.shape))
                    for r in reader.iterShapeRecords()]
    if {code for code, _ in polygons} != {g for g in places if g.startswith("09")}:
        raise ValueError("Unexpected planning region codes")

    sites = (DATA / "live/sites.zip").read_bytes()
    mapping = {}
    with ZipFile(io.BytesIO(sites)) as archive:
        records = csv.DictReader(io.TextIOWrapper(archive.open("aqs_sites.csv"), encoding="latin1"))
        for row in records:
            if row["State Code"] != "09" or (row["Site Closed Date"] or "9999") < "2026":
                continue
            site = "09" + row["County Code"] + row["Site Number"]
            lat, lon = float(row["Latitude"]), float(row["Longitude"])
            point = Point(lon, lat)
            matches = {code for code, polygon in polygons if polygon.contains(point)}
            if len(matches) == 1:
                mapping[site] = [matches.pop(), lat, lon]
    if not mapping:
        raise ValueError("No Connecticut station matches")
    index = dict(counties=places, connecticut=mapping, tiger_sha256=TIGER_HASH,
                 census_sha256=hashes["2025"], sites_sha256=hashlib.sha256(sites).hexdigest())
    path = DATA / "live_geography.json"
    temp = path.with_suffix(".part")
    temp.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)
    print(len(places), "counties and equivalents,", len(mapping), "mapped Connecticut stations")


if __name__ == "__main__":
    build()
