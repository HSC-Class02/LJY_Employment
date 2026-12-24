"use strict";

const mapGroups = [
  { name: "고용 현황", indicators: [
    { id: "rate", label: "고용률", field: "employment_rate_pct", unit: "%", thresholds: [50, 55, 60, 65, 70, 75] },
    { id: "count", label: "취업자 수", field: "employed_thousands", unit: "천 명", thresholds: [10, 25, 50, 100, 200, 400] },
    { id: "rate-yoy", label: "고용률 전년 동기 증감", field: "rate_yoy_pp", unit: "%p", steps: [1, 3] },
    { id: "count-yoy", label: "취업자 수 전년 동기 증감", field: "employed_yoy_thousands", unit: "천 명", steps: [2, 8] }
  ] },
  { name: "산업 구조", dataset: "industry", indicators: [
    { id: "sector-share", label: "산업별 취업자 비중", unit: "%", thresholds: [5, 10, 20, 30, 40, 50] },
    { id: "sector-yoy", label: "산업 비중 전년 동기 증감", unit: "%p", steps: [1, 3] }
  ] },
  { name: "청년·고령층", dataset: "age", indicators: [
    { id: "youth", label: "청년 고용률 (15~29세)", field: "youth_15_29_rate_pct", unit: "%", thresholds: [25, 30, 40, 50, 60, 70] },
    { id: "senior", label: "고령층 고용률 (65세 이상)", field: "age_65plus_rate_pct", unit: "%", thresholds: [25, 30, 40, 50, 60, 70] },
    { id: "age-gap", label: "고령층−청년 고용률 격차", unit: "%p", steps: [5, 15] }
  ] }
];
const mapIndicators = mapGroups.flatMap(group => group.indicators.map(indicator => ({ ...indicator, dataset: group.dataset })));
const mapBlue = ["#edf7f7", "#d5eaed", "#acd9df", "#7bbcc9", "#4e97ab", "#2c7189", "#12445f"];
const mapDiverging = ["#a24222", "#d1844b", "#f1c59d", "#f1f0eb", "#acd7cf", "#54a496", "#14675f"];
const mapMissing = "#ccd3d5";
let cachedMapShapes;

function activeMapIndicator() {
  return mapIndicators.find(indicator => indicator.id === state.mapIndicator);
}

function activeMapSector() {
  return sectors.find(sector => sector.id === state.industryMetric);
}

function mapRecords(indicator) {
  if (indicator.dataset === "industry") return byIndustry.get(state.period);
  if (indicator.dataset === "age") return byAge.get(agePeriod);
  return byEmployment.get(state.period);
}

function mapLabel(indicator) {
  return indicator.dataset === "industry" ? `${activeMapSector().label} · ${indicator.label}` : indicator.label;
}

function mapValue(row, indicator) {
  if (!row) return null;
  if (indicator.field) return row[indicator.field];
  if (indicator.id === "age-gap") return ageGap(row);
  const sector = state.industryMetric;
  if (indicator.id === "sector-share") {
    const value = industryShare(row, sector);
    return present(value) ? round1(value) : null;
  }
  return industryDelta(row, byIndustry.get(previousId(row.period))?.get(row.key), sector);
}

function mapFlag(row, indicator) {
  if (indicator.dataset === "industry") {
    const sector = state.industryMetric;
    const earlier = indicator.id === "sector-yoy" && byIndustry.get(previousId(row.period))?.get(row.key);
    return isFlagged(row, sector) || isFlagged(earlier, sector);
  }
  if (indicator.id === "youth") return row.youth_rate_rse25 === 1;
  if (indicator.id === "senior") return row.age_65plus_rate_rse25 === 1;
  return indicator.id === "age-gap" && (row.youth_rate_rse25 === 1 || row.age_65plus_rate_rse25 === 1);
}

function formatMapValue(value, indicator) {
  if (indicator.steps) return signed(value, indicator.unit, indicator.unit === "천 명" ? number : decimal);
  return indicator.unit === "천 명" ? thousands(value) : pct(value);
}

function mapIntervals(indicator) {
  if (indicator.thresholds) {
    const edges = indicator.thresholds;
    return [...edges, Infinity].map((edge, i) => ({
      color: mapBlue[i],
      label: i === 0 ? `${edge} 미만` : (i === edges.length ? `${edges.at(-1)} 이상` : `${edges[i - 1]}~${edge} 미만`),
      includes: value => value < edge
    }));
  }

  const [near, far] = indicator.steps;
  const labels = [`−${far} 이하`, `−${far} 초과~−${near} 이하`, `−${near} 초과~0 미만`, "0",
    `0 초과~+${near} 미만`, `+${near}~+${far} 미만`, `+${far} 이상`];
  const tests = [
    value => value <= -far, value => value <= -near, value => value < 0, value => value === 0,
    value => value < near, value => value < far, () => true
  ];
  return labels.map((label, i) => ({ label, color: mapDiverging[i], includes: tests[i] }));
}

function mapLegend(indicator) {
  const entries = mapIntervals(indicator).concat({ label: "공표·비교값 없음", color: mapMissing });
  return `<div class="map-legend" aria-label="지도 범례">
    <span class="map-legend-unit">구간 (${safe(indicator.unit)})</span>
    <ul>${entries.map(entry => `<li><i style="--swatch:${entry.color}" aria-hidden="true"></i>${safe(entry.label)}</li>`).join("")}</ul>
  </div>`;
}

function mapDetail(row, indicator) {
  const value = mapValue(row, indicator);
  let rows;
  if (indicator.dataset === "age") {
    rows = [
      ["youth", "청년 고용률", pct(row.youth_15_29_rate_pct) + flag(row.youth_rate_rse25 === 1)],
      ["youth-count", "청년 취업자 수", persons(row.youth_15_29_employed_persons)],
      ["senior", "고령층 고용률", pct(row.age_65plus_rate_pct) + flag(row.age_65plus_rate_rse25 === 1)],
      ["senior-count", "고령층 취업자 수", persons(row.age_65plus_employed_persons)],
      ["age-gap", "고령층−청년 격차", signed(ageGap(row), "%p", decimal)]
    ];
  } else if (indicator.dataset === "industry") {
    const yoy = mapIndicators.find(metric => metric.id === "sector-yoy");
    const change = mapValue(row, yoy);
    const sector = state.industryMetric;
    rows = [
      ["sector-count", "선택 산업 취업자 수", thousands(row[`${sector}_thousands`]) + flag(isFlagged(row, sector))],
      ["total-count", "전체 취업자 수", thousands(row.employed_thousands)],
      ["sector-share", "현재 산업별 취업자 비중", pct(industryShare(row, sector)) + flag(isFlagged(row, sector))],
      ["sector-yoy", "산업 비중 전년 동기 증감", formatMapValue(change, yoy) + flag(present(change) && mapFlag(row, yoy))]
    ];
  } else {
    rows = [
      ["rate", "고용률", pct(row.employment_rate_pct)],
      ["count", "취업자 수", thousands(row.employed_thousands)],
      ["rate-yoy", "고용률 전년 동기 증감", signed(row.rate_yoy_pp, "%p", decimal)],
      ["count-yoy", "취업자 수 전년 동기 증감", signed(row.employed_yoy_thousands, "천 명", number)]
    ];
  }
  return `<aside class="card map-detail">
    <div class="map-detail-period">${safe(periodById(row.period).label)}</div>
    <h2 class="card-title">${safe(row.label)}</h2>
    <div class="map-detail-primary">
      <span>${safe(mapLabel(indicator))}</span>
      <strong>${formatMapValue(value, indicator)}${flag(present(value) && mapFlag(row, indicator))}</strong>
    </div>
    <dl>${rows.filter(([id]) => id !== indicator.id).map(([, label, shown]) =>
      `<div><dt>${safe(label)}</dt><dd>${shown}</dd></div>`
    ).join("")}</dl>
    ${indicator.dataset ? '<p class="chart-caption">*는 공표자료에서 확인된 상대표준오차 25% 이상 표시입니다.</p>' : ""}
  </aside>`;
}

function mapPanel(rows, current) {
  const indicator = activeMapIndicator();
  const count = rows.filter(row => present(mapValue(row, indicator))).length;
  const title = mapLabel(indicator);
  const attribution = boundaries.source;
  const scope = state.province || "전국";
  return `<section class="map-layout" aria-label="지역별 고용 지표 지도">
    <article class="card map-card">
      <div class="map-controls">
        <div class="field"><label for="map-indicator">지도 지표</label><select id="map-indicator">
          ${mapGroups.map(group => `<optgroup label="${safe(group.name)}">${group.indicators.map(m => option(m.id, m.label)).join("")}</optgroup>`).join("")}
        </select></div>
        ${indicator.dataset === "industry" ? `<div class="field"><label for="map-sector">산업</label><select id="map-sector">
           ${sectors.map(sector => option(sector.id, sector.label)).join("")}
        </select></div>` : ""}
      </div>
      <div class="map-header">
        <div>
          <h2 class="card-title">${safe(title)}</h2>
          <p class="subtle">${safe(scope)} · ${safe(periodById(current.period).label)} · 공표값 ${count} / ${rows.length}곳</p>
        </div>
        <button type="button" class="button" data-map-zoom aria-pressed="${state.mapZoom}">${state.mapZoom ? "비교 범위 보기" : "상세 지역 확대"}</button>
      </div>
      ${count === 0 && indicator.steps && indicator.dataset !== "age" ? '<p class="note">두 반기의 공표값이 있는 지역에서 전년 동기 증감을 표시합니다.</p>' : ""}
      <div class="map-stage">
        <canvas id="district-map" width="1100" height="1040" role="img" aria-label="${safe(scope)} 시군구 지도 · ${safe(title)}" aria-describedby="map-guide">
          시군구별 지도 지표는 아래 표에서 확인할 수 있습니다.
        </canvas>
        <output id="map-hover" class="map-hover" hidden></output>
      </div>
      <p class="chart-caption" id="map-guide">시도 선택으로 확대하고 지도, 상세 시군구 목록, 아래 표에서 지역을 선택할 수 있습니다.</p>
      ${mapLegend(indicator)}
      <p class="chart-caption">색상 구간은 반기·시도에 공통으로 적용합니다. 경계 기준일 ${safe(attribution.version)} · 세종은 통계 공표 범위 밖입니다.
        ${link(attribution.provider_url, "SGIS 공공누리 제1유형")} · ${link(attribution.dataset_url, "vuski/admdongkor")} · ${link(attribution.derived_license_url, "CC BY 4.0")}</p>
    </article>
    ${mapDetail(current, indicator)}
  </section>
  ${tableShell("지도 지표의 시군구별 수치", "지도와 동일한 조사 반기·지표를 표시합니다.")}`;
}

function decodeMap() {
  // Coordinates are quantized in the same metre units on both axes. The canvas y-axis points south.
  const coordinates = boundaries.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => [x += dx, -(y += dy)]);
  });
  return boundaries.objects.districts.geometries.map(shape => {
    const path = new Path2D();
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polygon of shape.arcs) {
      for (const ring of polygon) {
        let begin = true;
        for (const reference of ring) {
          const points = reference >= 0 ? coordinates[reference] : [...coordinates[~reference]].reverse();
          for (const [x, y] of points) {
            if (begin) {
              path.moveTo(x, y);
              begin = false;
            } else {
              path.lineTo(x, y);
            }
            box[0] = Math.min(box[0], x);
            box[1] = Math.min(box[1], y);
            box[2] = Math.max(box[2], x);
            box[3] = Math.max(box[3], y);
          }
        }
        path.closePath();
      }
    }
    return { key: shape.id, province: shape.id.split("/")[0], path, box };
  });
}

function mapView(shapes, canvas) {
  const box = state.mapZoom && shapes.find(s => s.key === state.focus)?.box;
  const extent = box || [
    Math.min(...shapes.map(s => s.box[0])), Math.min(...shapes.map(s => s.box[1])),
    Math.max(...shapes.map(s => s.box[2])), Math.max(...shapes.map(s => s.box[3]))
  ];
  const width = Math.max(extent[2] - extent[0], box ? 480 : 1);
  const height = Math.max(extent[3] - extent[1], box ? 480 : 1);
  const padding = box ? 220 : 88;
  const scale = Math.min((canvas.width - padding) / width, (canvas.height - padding) / height);
  return {
    scale,
    x: (canvas.width - (extent[0] + extent[2]) * scale) / 2,
    y: (canvas.height - (extent[1] + extent[3]) * scale) / 2
  };
}

function drawDistrictMap() {
  const canvas = el("district-map");
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;

  cachedMapShapes ??= decodeMap();
  const indicator = activeMapIndicator();
  const records = mapRecords(indicator);
  const intervals = mapIntervals(indicator);
  const within = cachedMapShapes.filter(shape => !state.province || shape.province === state.province);
  const view = mapView(within, canvas);
  const inView = ({ box }) => box[2] * view.scale + view.x >= 0 && box[0] * view.scale + view.x <= canvas.width
    && box[3] * view.scale + view.y >= 0 && box[1] * view.scale + view.y <= canvas.height;
  const viewed = cachedMapShapes.filter(inView).map(shape => {
    const inside = !state.province || shape.province === state.province;
    const row = inside ? records.get(shape.key) : null;
    const value = mapValue(row, indicator);
    const color = inside
      ? (present(value) ? intervals.find(entry => entry.includes(value)).color : mapMissing)
      : "#e8eeec";
    return { ...shape, inside, row, value, color };
  });
  const pointTargets = viewed.filter(shape => shape.inside).reverse();
  const selected = viewed.find(shape => shape.key === state.focus);
  const tooltip = el("map-hover");
  let over = null;

  function paint() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#f1f7fa";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    ctx.lineJoin = "round";
    for (const shape of viewed) {
      ctx.fillStyle = shape.color;
      ctx.fill(shape.path, "evenodd");
      ctx.strokeStyle = shape.inside ? "#fafcfc" : "#d3dedc";
      ctx.lineWidth = 1.55 / view.scale;
      ctx.stroke(shape.path);
    }
    for (const [shape, width, color] of [[selected, 4.5, "#123d3b"], [over, 3.5, "#243f58"]]) {
      if (!shape) continue;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = (width + 3) / view.scale;
      ctx.stroke(shape.path);
      ctx.strokeStyle = color;
      ctx.lineWidth = width / view.scale;
      ctx.stroke(shape.path);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function hit(event) {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) * canvas.width / rect.width - view.x) / view.scale;
    const y = ((event.clientY - rect.top) * canvas.height / rect.height - view.y) / view.scale;
    return pointTargets.find(({ path, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]
      && ctx.isPointInPath(path, x, y, "evenodd"));
  }

  canvas.addEventListener("pointermove", event => {
    const shape = hit(event);
    if (shape === over) return;
    over = shape;
    canvas.style.cursor = shape?.row ? "pointer" : "default";
    tooltip.hidden = !shape;
    if (shape) {
      tooltip.textContent = shape.row ? `${shape.row.label} · ${formatMapValue(shape.value, indicator)}${present(shape.value) && mapFlag(shape.row, indicator) ? "*" : ""}`
        : "세종특별자치시 · 공표 범위 밖";
    }
    paint();
  });
  canvas.addEventListener("pointerleave", () => { over = null; tooltip.hidden = true; paint(); });
  canvas.addEventListener("click", event => {
    const shape = hit(event);
    if (shape?.row) chooseDistrict(shape.key);
  });
  paint();
}

