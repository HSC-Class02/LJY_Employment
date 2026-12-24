"""Build the standalone GitHub Pages dashboard from the committed CSV files."""

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT.parent / "docs"
DATA = DOCS / "data"
TEXT_FIELDS = {"period", "province", "district", "rse25_sectors", "source_id"}


def read_csv(filename):
    with (DATA / filename).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        fields = next(reader)
        rows = [[parse(field, value) for field, value in zip(fields, row, strict=True)] for row in reader]
    return {"fields": fields, "rows": rows}


def parse(field, value):
    if field in TEXT_FIELDS:
        return value
    if value == "":
        return None
    return float(value) if "." in value else int(value)


def partition(dataset):
    periods = {}
    for period, province, district, *_ in dataset["rows"]:
        places = periods.setdefault(period, set())
        if (province, district) in places:
            raise ValueError(f"Duplicate region: {period} {province} {district}")
        places.add((province, district))
    return periods


def build():
    meta = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))
    employment = read_csv("employment.csv")
    industry = read_csv("industry.csv")
    age = read_csv("age_employment.csv")
    scope = partition(employment)
    periods = [period["id"] for period in meta["periods"]]
    if list(scope) != periods or partition(industry) != scope:
        raise ValueError("Employment, industry and source periods or regions differ")
    latest_regions = scope[periods[-1]]
    if len(latest_regions) != 228 or any(regions != latest_regions for regions in scope.values()):
        raise ValueError("Expected the same 228 districts for each employment period")
    if partition(age) != {periods[-1]: latest_regions}:
        raise ValueError("Age data must cover the latest period for the same regions")
    payload = {"meta": meta, "employment": employment, "industry": industry, "age": age}
    packed = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    page = (ROOT / "template.html").read_text(encoding="utf-8")
    page = page.replace("/* STYLE */", (ROOT / "style.css").read_text(encoding="utf-8"))
    page = page.replace("/* DATA */", packed)
    page = page.replace("/* SCRIPT */", (ROOT / "app.js").read_text(encoding="utf-8"))
    (DOCS / "index.html").write_text(page, encoding="utf-8")


if __name__ == "__main__":
    build()
