"""Build the standalone GitHub Pages dashboard from the committed CSV files."""

import csv
import json
from decimal import Decimal, ROUND_HALF_UP
from html import escape
from pathlib import Path
from statistics import median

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


def snapshot(period, employment, age):
    employment_rows = [dict(zip(employment["fields"], row)) for row in employment["rows"] if row[0] == period["id"]]
    age_rows = [dict(zip(age["fields"], row)) for row in age["rows"] if row[0] == period["id"]]
    rates = [row["employment_rate_pct"] for row in employment_rows]
    changes = [row["rate_yoy_pp"] for row in employment_rows if row["rate_yoy_pp"] is not None]
    displayed_median = Decimal(str(median(rates))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    age_higher = sum(row["age_65plus_rate_pct"] > row["youth_15_29_rate_pct"] for row in age_rows)
    figures = [
        ("시군구 고용률 중앙값", f"{displayed_median}%", f"{len(rates)}곳 · {min(rates):.1f}%~{max(rates):.1f}%"),
        ("전년 동기 대비 고용률 상승", f"{sum(change > 0 for change in changes)}곳", f"비교 가능 {len(changes)}곳"),
        ("고령층 고용률이 청년보다 높은 시군구", f"{age_higher}곳", f"15~29세와 65세 이상 · {len(age_rows)}곳"),
    ]
    rows = "\n".join(
        f'<tr><th scope="row">{escape(name)}</th><td>{escape(value)}</td><td>{escape(scope)}</td></tr>'
        for name, value, scope in figures
    )
    return f"""<article class="card">
      <h2 class="card-title">{escape(period["label"])} 시군구 고용 요약</h2>
      <p class="subtle">국가데이터처 지역별고용조사 · 거주지 기준</p>
      <table class="summary-table snapshot-table">
        <thead><tr><th scope="col">지표</th><th scope="col">값</th><th scope="col">비교 범위</th></tr></thead>
        <tbody>{rows}</tbody>
      </table>
    </article>"""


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
    boundaries = json.loads((DATA / "district-boundaries.topojson").read_text(encoding="utf-8"))
    boundary_ids = [shape["id"] for shape in boundaries["objects"]["districts"]["geometries"]]
    expected_boundaries = {f"{province}/{district}" for province, district in latest_regions} | {"세종/세종시"}
    if len(boundary_ids) != len(expected_boundaries) or set(boundary_ids) != expected_boundaries:
        raise ValueError("The map must have one boundary per statistical district and an unclassified Sejong")
    latest = meta["periods"][-1]
    payload = {"meta": meta, "employment": employment, "industry": industry, "age": age, "boundaries": boundaries}
    packed = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    page = (ROOT / "template.html").read_text(encoding="utf-8")
    page = page.replace("<!-- PERIOD -->", escape(latest["label"]))
    page = page.replace("<!-- RELEASE -->", f"{escape(latest['published'])} 공표")
    page = page.replace("<!-- SUMMARY -->", snapshot(latest, employment, age))
    page = page.replace("/* STYLE */", (ROOT / "style.css").read_text(encoding="utf-8"))
    page = page.replace("/* DATA */", packed)
    page = page.replace("/* MAP SCRIPT */", (ROOT / "map.js").read_text(encoding="utf-8"))
    page = page.replace("/* SCRIPT */", (ROOT / "app.js").read_text(encoding="utf-8"))
    for target in (ROOT.parent, DOCS):
        (target / "index.html").write_text(page, encoding="utf-8")


if __name__ == "__main__":
    build()
