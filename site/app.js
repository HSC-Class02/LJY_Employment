"use strict";

const { meta, employment, industry, age, boundaries } = JSON.parse(document.querySelector("#regional-data").textContent);
const number = new Intl.NumberFormat("ko-KR");
const whole = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ko = new Intl.Collator("ko-KR");
const periods = meta.periods;
const latest = periods.at(-1);
const provinces = [...new Set(employment.rows.map(row => row[1]))];
const sectors = [
  { id: "agriculture", label: "농림어업", short: "농림어업" },
  { id: "mining_manufacturing", label: "광·제조업", short: "광·제조업" },
  { id: "construction", label: "건설업", short: "건설업" },
  { id: "retail_hospitality", label: "도소매·숙박음식점업", short: "도소매·숙박" },
  { id: "utilities_transport_ict_finance", label: "전기·운수·통신·금융업", short: "전기·운수 등" },
  { id: "business_personal_public_services", label: "사업·개인·공공서비스업", short: "사업·공공 등" }
];
const employmentMetrics = [
  { id: "employment_rate_pct", label: "고용률", unit: "%", format: pct },
  { id: "employed_thousands", label: "취업자 수", unit: "천 명", format: thousands }
];
const ageMetrics = [
  { id: "youth_15_29_rate_pct", label: "청년 15~29세", unit: "%", format: pct, flag: "youth_rate_rse25", tone: "youth" },
  { id: "age_65plus_rate_pct", label: "고령층 65세 이상", unit: "%", format: pct, flag: "age_65plus_rate_rse25", tone: "senior" }
];

function index(dataset) {
  return dataset.rows.reduce((all, row) => {
    const record = Object.fromEntries(dataset.fields.map((name, i) => [name, row[i]]));
    const period = record.period;
    record.key = `${record.province}/${record.district}`;
    record.label = `${record.province} ${record.district}`;
    if (!all.has(period)) all.set(period, new Map());
    all.get(period).set(record.key, record);
    return all;
  }, new Map());
}

const byEmployment = index(employment);
const byIndustry = index(industry);
const byAge = index(age);
const agePeriod = [...byAge.keys()].at(-1);
const defaultPlace = "경기/화성시";
const state = {
  tab: globalThis.location?.hash === "#map" ? "map" : "employment", period: latest.id, province: "", focus: defaultPlace,
  employmentMetric: employmentMetrics[0].id, ageMetric: ageMetrics[0].id,
  industryMetric: "mining_manufacturing", mapIndicator: "rate", mapZoom: false, search: "",
  sorts: {
    employment: { key: "employment_rate_pct", direction: -1 },
    industry: { key: "mining_manufacturing", direction: -1 },
    age: { key: "youth_15_29_rate_pct", direction: -1 },
    map: { key: "map_value", direction: -1 }
  }
};

const el = id => document.getElementById(id);
const periodById = id => periods.find(p => p.id === id);
const periodShort = id => `${id.slice(2, 4)}년 ${id.endsWith("H1") ? "상" : "하"}`;
const previousId = id => `${Number(id.slice(0, 4)) - 1}${id.slice(4)}`;
const present = value => value !== null && value !== undefined;
const safe = value => String(value).replace(/[&<>"']/g, c => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
));
const option = (value, label) => `<option value="${safe(value)}">${safe(label)}</option>`;
function pct(n) { return present(n) ? `${decimal.format(n)}%` : "—"; }
function thousands(n) { return present(n) ? `${number.format(n)}천 명` : "—"; }
function persons(n) { return present(n) ? `${number.format(n)}명` : "—"; }
function round1(value) { return Math.sign(value) * Math.round((Math.abs(value) + 1e-10) * 10) / 10; }

function signed(value, unit, format) {
  if (!present(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${format.format(Math.abs(value))}${unit}`;
}

function delta(value, unit, format) {
  const status = value > 0 ? "pos" : value < 0 ? "neg" : "";
  return `<span class="${status}">${signed(value, unit, format)}</span>`;
}

function median(values) {
  const sorted = values.filter(present).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return percentile(sorted, .5);
}

function percentile(sorted, fraction) {
  const index = (sorted.length - 1) * fraction;
  const low = Math.floor(index);
  return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
}

function directions(values) {
  const result = { up: 0, same: 0, down: 0, total: 0 };
  for (const value of values) {
    if (!present(value)) continue;
    result[value > 0 ? "up" : value < 0 ? "down" : "same"]++;
    result.total++;
  }
  return result;
}

function cohort(records) {
  return [...records.values()].filter(row => !state.province || row.province === state.province);
}

function descending(rows, getter) {
  return rows.filter(row => present(getter(row))).sort((a, b) => getter(b) - getter(a) || ko.compare(a.label, b.label));
}

function industryShare(row, sector) {
  const count = row?.[`${sector}_thousands`];
  return present(count) && row.employed_thousands ? count / row.employed_thousands * 100 : null;
}

function isFlagged(row, sector) {
  return row?.rse25_sectors?.split("|").includes(sector);
}

function flag(isMarked) {
  return isMarked ? '<sup class="flag" title="상대표준오차 25% 이상" aria-label="상대표준오차 25% 이상">*</sup>' : "";
}

function regionButton(row, className) {
  return `<button type="button" class="${className}" data-pick="${safe(row.key)}">${safe(row.label)}</button>`;
}

function kpi(label, value, detail) {
  return `<div class="kpi"><span>${safe(label)}</span><strong>${safe(value)}</strong><small>${safe(detail)}</small></div>`;
}

function heading(title, description) {
  return `<div class="card-head"><h2 class="card-title">${safe(title)}</h2><p class="subtle">${safe(description)}</p></div>`;
}

function segment(options, stateKey) {
  return `<div class="segment" role="group" aria-label="지표">${options.map(m => (
    `<button type="button" data-control="${stateKey}" data-value="${m.id}" aria-pressed="${state[stateKey] === m.id}">${safe(m.label)}</button>`
  )).join("")}</div>`;
}

function track(value, max, secondary = false) {
  const width = present(value) && max > 0 ? Math.max(0, Math.min(100, value / max * 100)) : 0;
  return `<span class="track" aria-hidden="true"><i class="${secondary ? "old" : ""}" style="width:${width}%"></i></span>`;
}

function ranking(rows, metric) {
  const ranked = descending(rows, row => row[metric.id]).slice(0, 8);
  const max = metric.unit === "%" ? 100 : (ranked[0]?.[metric.id] ?? 1);
  return `<div class="bars">${ranked.map(row => {
    const value = row[metric.id];
    return `<div class="bar-row ${row.key === state.focus ? "current" : ""} ${metric.tone ?? ""}">
      ${regionButton(row, "chart-select")}${track(value, max)}
      <span class="bar-val">${safe(metric.format(value))}${flag(metric.flag && row[metric.flag] === 1)}</span>
    </div>`;
  }).join("")}</div>`;
}

function trend(values, title, unit, format) {
  const available = values.filter(p => present(p.value));
  if (!available.length) return '<p class="note">이 지역의 선택 산업에 공표된 값이 없습니다.</p>';
  const isRate = unit === "%";
  const minValue = Math.min(...available.map(p => p.value));
  const maxValue = Math.max(...available.map(p => p.value));
  const padding = Math.max((maxValue - minValue) * .22, isRate ? .5 : 2);
  const min = Math.max(0, isRate ? Math.floor((minValue - padding) * 2) / 2 : Math.floor(minValue - padding));
  const max = Math.min(isRate ? 100 : Infinity, Math.ceil(maxValue + padding));
  const width = 460;
  const left = 46;
  const right = 42;
  const top = 26;
  const base = 188;
  const x = i => left + (width - left - right) * i / Math.max(values.length - 1, 1);
  const y = value => base - (value - min) / (max - min) * (base - top);
  const points = values.map((p, i) => ({ ...p, x: x(i), y: present(p.value) ? y(p.value) : null }));
  const periodX = points.find(p => p.period === state.period)?.x;
  const grid = [0, 1, 2, 3].map(i => {
    const value = min + (max - min) * i / 3;
    return `<line class="gridline" x1="${left}" x2="${width-right}" y1="${y(value)}" y2="${y(value)}"/>
      <text x="${left-7}" y="${y(value)+4}" text-anchor="end">${(isRate ? decimal : whole).format(value)}</text>`;
  }).join("");
  const paths = points.slice(1).map((p, i) => {
    const prev = points[i];
    if (!present(prev.y) || !present(p.y)) return "";
    return `<path class="series" d="M${prev.x} ${prev.y} L${p.x} ${p.y}"/>`;
  }).join("");
  const annotation = points.map(p => {
    const xLabel = `<text x="${p.x}" y="214" text-anchor="middle">${periodShort(p.period)}</text>`;
    if (!present(p.y)) return xLabel;
    const shown = format(p.value) + (p.flag ? "*" : "");
    return xLabel + `<g class="trend-point" tabindex="0" role="img" aria-label="${safe(periodById(p.period).label)} ${safe(shown)}">
        <circle cx="${p.x}" cy="${p.y}" r="${p.period === state.period ? 6 : 4}" class="${p.period === state.period ? "picked" : ""}"><title>${safe(periodById(p.period).label)} · ${safe(shown)}</title></circle>
        <text class="value-text" x="${p.x}" y="${p.y-13}" text-anchor="middle">${safe(shown)}</text>
      </g>`;
  }).join("");
  return `<svg class="trend-svg" viewBox="0 0 ${width} 228" role="group" aria-label="${safe(title)} (${safe(unit)})">
      ${grid}
      ${present(periodX) ? `<line x1="${periodX}" x2="${periodX}" y1="${top}" y2="${base}" stroke="#9dbfb2" stroke-dasharray="3 3"/>` : ""}
      ${paths}${annotation}
    </svg>`;
}

function rateDistribution(rows) {
  const ordered = descending(rows, row => row.employment_rate_pct).reverse();
  const rates = ordered.map(row => row.employment_rate_pct);
  const start = Math.floor(rates[0] / 5) * 5;
  const length = Math.max(1, Math.ceil((rates.at(-1) - start) / 5));
  const counts = Array(length).fill(0);
  for (const rate of rates) counts[Math.min(length - 1, Math.floor((rate - start) / 5))]++;
  const medianRate = percentile(rates, .5);
  const selected = rows.find(r => r.key === state.focus)?.employment_rate_pct;
  const selectedBin = Math.min(length - 1, Math.floor((selected - start) / 5));
  const max = Math.max(...counts);
  return `<article class="card">
    ${heading("시군구 고용률 분포", "고용률 5%p 구간별 시군구 수")}
    <div class="histogram" style="--bins:${length}" role="list">
      ${counts.map((count, i) => {
        const from = start + i * 5;
        const to = from + 5;
        return `<div class="histogram-bin${i === selectedBin ? " highlighted" : ""}" role="listitem"
              aria-label="${from}%부터 ${to}% 구간, ${number.format(count)}곳${i === selectedBin ? ", 상세 시군구 포함" : ""}">
          <div class="histogram-bar" style="--height:${count / max * 100}%">
            <span>${number.format(count)}</span><i aria-hidden="true"></i>
          </div>
          <span class="histogram-label" aria-hidden="true">${from}–${to}</span>
        </div>`;
      }).join("")}
    </div>
    <p class="chart-caption">가운데 50%의 고용률은 <strong>${pct(percentile(rates, .25))}~${pct(percentile(rates, .75))}</strong>이고, 중앙값은 ${pct(medianRate)}입니다.</p>
    <p class="chart-caption">최저 ${safe(ordered[0].label)} ${pct(rates[0])} · 최고 ${safe(ordered.at(-1).label)} ${pct(rates.at(-1))}</p>
  </article>`;
}

function employmentChanges(rows) {
  const rate = directions(rows.map(r => r.rate_yoy_pp));
  const employed = directions(rows.map(r => r.employed_yoy_thousands));
  const bothUp = rows.filter(r => r.rate_yoy_pp > 0 && r.employed_yoy_thousands > 0).length;
  const bothDown = rows.filter(r => r.rate_yoy_pp < 0 && r.employed_yoy_thousands < 0).length;
  const groups = [["up", "증가"], ["same", "보합"], ["down", "감소"]];
  const metrics = [["고용률", rate], ["취업자 수", employed]];
  return `<article class="card">
    ${heading("전년 동기 대비 고용 변화", "지표별 공표 증감 방향과 시군구 수")}
    ${rate.total || employed.total ? `
      <div class="direction-summary">
        ${metrics.filter(([, counts]) => counts.total).map(([name, counts]) => `
          <div class="direction-line" aria-hidden="true">
            <span>${name}</span>
            <div class="direction-bar">${groups.map(([key]) =>
              `<span class="${key}" style="width:${counts[key] / counts.total * 100}%"></span>`
            ).join("")}</div>
          </div>`).join("")}
      </div>
      <table class="summary-table">
        <thead><tr><th scope="col">지표</th>${groups.map(([key, label]) =>
          `<th scope="col"><i class="direction-chip ${key}" aria-hidden="true"></i>${label}</th>`
        ).join("")}</tr></thead>
        <tbody>${metrics.map(([name, counts]) => `<tr><th scope="row">${name}</th>
          ${groups.map(([key]) => `<td>${counts.total ? `${number.format(counts[key])}곳` : "—"}</td>`).join("")}
        </tr>`).join("")}</tbody>
      </table>
      <p class="chart-caption">고용률과 취업자 수가 함께 증가한 곳은 <strong>${number.format(bothUp)}곳</strong>, 함께 감소한 곳은 ${number.format(bothDown)}곳입니다.</p>
    ` : '<p class="note">전년 동기 비교 자료는 2025년 상반기부터 제공합니다.</p>'}
  </article>`;
}

function pairRow(value, legend, max, secondary, flagged = false, tone = "") {
  return `<div class="pair-row ${tone}" aria-label="${safe(legend)} ${safe(pct(value))}">
    ${track(value, max, secondary)}<span class="bar-val">${pct(value)}${flag(flagged)}</span>
  </div>`;
}

function industryBars(current, previous) {
  const values = sectors.flatMap(s => [industryShare(current, s.id), industryShare(previous, s.id)]).filter(present);
  const max = Math.max(10, Math.ceil(Math.max(0, ...values) / 10) * 10);
  return `<div class="group-bars">${sectors.map(s => `<div class="group">
    <span class="group-label">${safe(s.label)}</span>
    ${pairRow(industryShare(current, s.id), periodById(current.period).label, max, false, isFlagged(current, s.id))}
    ${previous ? pairRow(industryShare(previous, s.id), periodById(previous.period).label, max, true, isFlagged(previous, s.id)) : ""}
  </div>`).join("")}</div>`;
}

function industryDelta(row, previous, sector) {
  const before = industryShare(previous, sector);
  const after = industryShare(row, sector);
  return present(before) && present(after) ? round1(after - before) : null;
}

function extremes(rows) {
  const ranked = descending(rows, r => r.value);
  return ranked.filter(r => r.value > 0).slice(0, 4).concat(ranked.filter(r => r.value < 0).slice(-4));
}

function industryChangeChart(rows, sector) {
  const counts = directions(rows.map(r => r.value));
  const selected = extremes(rows);
  const span = Math.max(1, Math.ceil(Math.max(0, ...selected.map(r => Math.abs(r.value)))));
  const startingPeriod = periodById(previousId(state.period));
  return `<article class="card">
    ${heading(`${sector.label} 비중의 지역별 변화`,
      startingPeriod ? `${startingPeriod.label} → ${periodById(state.period).label} · 증가·감소 폭이 큰 지역 각각 최대 4곳`
        : "같은 반기끼리 비교하는 전년 동기 변화")}
    ${counts.total ? `
      <p class="figure-finding">비교 가능한 ${number.format(counts.total)}곳 중 <strong>${number.format(counts.up)}곳 증가</strong>
        <span> · ${number.format(counts.down)}곳 감소 · ${number.format(counts.same)}곳 보합</span></p>
      ${selected.length ? `<div class="comparison-rows">
        ${selected.map(row => {
          const width = Math.abs(row.value) / span * 50;
          return `<div class="comparison-row${row.key === state.focus ? " current" : ""}">
            ${regionButton(row, "chart-select")}
            <span class="change-track" aria-hidden="true"><i class="${row.value > 0 ? "up" : "down"}"
              style="left:${row.value > 0 ? 50 : 50 - width}%;width:${width}%"></i></span>
            <span class="bar-val">${delta(row.value, "%p", decimal)}${flag(row.marked)}</span>
          </div>`;
        }).join("")}
        <div class="comparison-axis" aria-hidden="true"><span></span><span>−${span}%p <b>0</b> +${span}%p</span><span></span></div>
      </div>` : '<p class="note">공표 인원으로 계산한 모든 지역의 변화가 소수 첫째 자리에서 0.0%p입니다.</p>'}
      <p class="chart-caption">*는 두 기간 중 상대표준오차 25% 이상으로 표시된 산업 취업자 추정치가 있는 경우입니다.</p>
    ` : '<p class="note">선택 범위에 두 기간의 산업 비중 비교값이 없습니다.</p>'}
  </article>`;
}

function ageGap(row) {
  const youth = row.youth_15_29_rate_pct;
  const senior = row.age_65plus_rate_pct;
  return present(youth) && present(senior) ? round1(senior - youth) : null;
}

function ageGapChart(rows) {
  const gaps = rows.map(r => ({ ...r, value: ageGap(r) }));
  const counts = directions(gaps.map(r => r.value));
  const selected = extremes(gaps);
  const medianGap = median(gaps.map(r => r.value));
  return `<article class="card">
    ${heading("청년과 고령층 고용률 격차", "두 집단의 차이가 큰 시군구 · 고령층 고용률에서 청년 고용률을 뺀 값")}
    <p class="figure-finding"><strong>고령층이 높은 곳 ${number.format(counts.up)}곳</strong> · 청년이 높은 곳 ${number.format(counts.down)}곳
      · 같음 ${number.format(counts.same)}곳 · 격차 중앙값 ${signed(medianGap, "%p", decimal)}</p>
    <div class="legend"><span><i class="legend-mark youth"></i>청년 15~29세</span><span><i class="legend-mark senior"></i>고령층 65세 이상</span></div>
    ${selected.length ? `<div class="comparison-rows">
      ${selected.map(row => {
        const youth = row.youth_15_29_rate_pct;
        const senior = row.age_65plus_rate_pct;
        const tooltip = `청년 ${pct(youth)} · 고령층 ${pct(senior)}`;
        return `<div class="comparison-row${row.key === state.focus ? " current" : ""}">
          ${regionButton(row, "chart-select")}
          <span class="age-link" title="${safe(tooltip)}" role="img" aria-label="${safe(tooltip)}">
            <i class="age-connector" style="left:${Math.min(youth, senior)}%;width:${Math.abs(senior - youth)}%"></i>
            <i class="age-dot age-youth" style="left:${youth}%"></i>
            <i class="age-dot age-senior" style="left:${senior}%"></i>
          </span>
          <span class="bar-val">${delta(row.value, "%p", decimal)}${flag(row.youth_rate_rse25 === 1 || row.age_65plus_rate_rse25 === 1)}</span>
        </div>`;
      }).join("")}
      <div class="comparison-axis" aria-hidden="true"><span></span><span>0% <b>50%</b> 100%</span><span></span></div>
    </div>` : '<p class="note">선택 범위에 0.0%p 이외의 연령대 격차가 없습니다.</p>'}
  </article>`;
}

function overviewPanel(allRows, current) {
  const topEmployment = descending(allRows, r => r.employed_thousands)[0];
  const metric = employmentMetrics.find(m => m.id === state.employmentMetric);
  const series = periods.map(p => ({ period: p.id, value: byEmployment.get(p.id).get(state.focus)?.[metric.id] }));
  const yoy = metric.unit === "%" ? current.rate_yoy_pp : current.employed_yoy_thousands;
  return `<div class="kpis">
      ${kpi("비교 시군구", `${allRows.length}곳`, state.province || "전국 공표 범위")}
      ${kpi("고용률 중앙값", pct(median(allRows.map(r => r.employment_rate_pct))), "시군구별 공표율 기준")}
      ${kpi("취업자 수 최다", thousands(topEmployment.employed_thousands), topEmployment.label)}
    </div>
    <div class="cards analysis-cards">
      ${rateDistribution(allRows)}
      ${employmentChanges(allRows)}
    </div>
    <div class="cards">
      <article class="card">
        ${heading("시군구 상위 지역", "지역을 선택해 상세 추이를 확인할 수 있습니다.")}
        ${segment(employmentMetrics, "employmentMetric")}
        ${ranking(allRows, metric)}
      </article>
      <article class="card">
        ${heading(`${current.label} · ${metric.label} 추이`, "4월·10월 기준 조사 추정치")}
        ${trend(series, `${current.label} ${metric.label} 추이`, metric.unit, metric.format)}
        <p class="chart-caption">${safe(periodById(state.period).label)} ${metric.format(current[metric.id])}
          ${present(yoy) ? ` · 전년 동기 ${delta(yoy, metric.unit === "%" ? "%p" : "천 명", metric.unit === "%" ? decimal : number)}` : ""}</p>
      </article>
    </div>
    ${tableShell("시군구별 고용 지표", "고용률 분모는 해당 지역의 15세 이상 거주 인구입니다.")}`;
}

function industryPanel(allRows, current) {
  const previous = byIndustry.get(previousId(state.period));
  const earlier = previous?.get(state.focus);
  const chosen = sectors.find(s => s.id === state.industryMetric);
  const changes = allRows.map(row => {
    const base = previous?.get(row.key);
    return { ...row, value: industryDelta(row, base, chosen.id), marked: isFlagged(row, chosen.id) || isFlagged(base, chosen.id) };
  });
  const currentShare = industryShare(current, chosen.id);
  const change = industryDelta(current, earlier, chosen.id);
  const currentCount = current[`${chosen.id}_thousands`];
  const earlierCount = earlier?.[`${chosen.id}_thousands`];
  const series = periods.map(p => {
    const record = byIndustry.get(p.id).get(state.focus);
    return { period: p.id, value: industryShare(record, chosen.id), flag: isFlagged(record, chosen.id) };
  });
  return `<div class="industry-filter">
      <label for="industry-metric">비교 산업</label>
      <select id="industry-metric">${sectors.map(s => option(s.id, s.label)).join("")}</select>
    </div>
    <div class="kpis">
      ${kpi(`${chosen.short} 비중`, pct(currentShare), current.label)}
      ${kpi("산업 비중 증감", signed(change, "%p", decimal), earlier ? "전년 동기 대비" : "전년 동기 자료 없음")}
      ${kpi("산업 취업자 수", thousands(currentCount), present(earlierCount) ? `전년 동기 ${thousands(earlierCount)}` : current.label)}
    </div>
    <div class="cards analysis-cards">
      <article class="card">
        ${heading(`${current.label} · 산업 구성`, "산업별 취업자가 해당 지역 전체 취업자에서 차지하는 비중")}
        <div class="legend"><span><i class="legend-mark"></i>${safe(periodById(state.period).label)}</span>
          ${earlier ? `<span><i class="legend-mark old"></i>${safe(periodById(earlier.period).label)}</span>` : ""}</div>
        ${industryBars(current, earlier)}
      </article>
      ${industryChangeChart(changes, chosen)}
    </div>
    <article class="card trend-wide">
      ${heading(`${current.label} · ${chosen.label} 비중 추이`, "반기별 산업 취업자 비중")}
      ${trend(series, `${chosen.label} 비중 추이`, "%", pct)}
      <p class="chart-caption">비중은 천 명 단위 공표 인원으로 계산했습니다. *는 상대표준오차 25% 이상입니다.</p>
    </article>
    ${tableShell("시군구별 산업 비중", "산업별 비중과 선택 산업의 취업자 수·비중 변화를 비교합니다. ‘—’는 공표값 또는 비교값이 없는 경우입니다.")}`;
}

function agePanel(allRows, current) {
  const youth = ageMetrics[0];
  const senior = ageMetrics[1];
  const youthMedian = median(allRows.map(row => row[youth.id]));
  const seniorMedian = median(allRows.map(row => row[senior.id]));
  const metric = ageMetrics.find(m => m.id === state.ageMetric);
  return `<div class="kpis">
      ${kpi("청년 고용률 중앙값", pct(youthMedian), `15~29세 · ${allRows.length}곳`)}
      ${kpi("고령층 고용률 중앙값", pct(seniorMedian), `65세 이상 · ${allRows.length}곳`)}
      ${kpi("상세 시군구 고용률 격차", signed(ageGap(current), "%p", decimal), `${current.label} · 고령층−청년`)}
    </div>
    <div class="cards analysis-cards">
      ${ageGapChart(allRows)}
      <article class="card">
        ${heading("연령별 고용률 상위 지역", "연령대를 선택해 시군구를 비교합니다.")}
        ${segment(ageMetrics, "ageMetric")}
        ${ranking(allRows, metric)}
      </article>
    </div>
    <article class="card">
      ${heading(`${current.label} · 연령별 고용`, "고용률의 분모는 각 연령대의 거주 인구입니다.")}
      <div class="age-overview">
        ${ageMetrics.map(m => `<div class="group">
          <span class="group-label"><span><i class="legend-mark ${m.tone}"></i>${m.label}</span>
          <span>${persons(current[m === youth ? "youth_15_29_employed_persons" : "age_65plus_employed_persons"])}</span></span>
          ${pairRow(current[m.id], m.label, 100, false, current[m.flag] === 1, m.tone)}
        </div>`).join("")}
      </div>
      <p class="chart-caption">취업자 수는 KOSIS의 천 명 단위(소수 첫째 자리)를 명 단위로 바꿔 표시합니다.</p>
    </article>
    ${tableShell("시군구별 청년·고령층 고용", "고령층 고용률에서 청년 고용률을 빼 격차를 계산했습니다. *는 공표된 상대표준오차 25% 이상 표시입니다.")}`;
}

function tableShell(title, description) {
  return `<article class="card table-card">
    <div class="table-head">
      <div><h2 class="card-title" id="table-title">${safe(title)}</h2><p class="subtle">${safe(description)}</p></div>
      <div class="table-tools">
        <input type="search" id="search" aria-label="표에서 지역 검색" placeholder="지역 검색" value="${safe(state.search)}">
        <button class="button" type="button" data-download="filtered">표 CSV</button>
      </div>
    </div>
    <div class="table-scroll" tabindex="0" role="region" aria-labelledby="table-title">
      <table aria-labelledby="table-title"><thead id="columns"></thead><tbody id="results"></tbody></table>
    </div>
    <p id="table-count" class="chart-caption" aria-live="polite"></p>
  </article>`;
}

function formatNumeric(value, format) {
  return present(value) ? format.format(value) : "—";
}

function column(key, label, format, title = label) {
  return { key, label, title, value: row => row[key], display: row => format(row[key]) };
}

function columnsForTab() {
  const initial = [
    column("province", "시도", safe),
    { key: "district", label: "시군구", title: "시군구", value: r => r.district, display: r => regionButton(r, "row-select") }
  ];
  if (state.tab === "employment") return initial.concat([
    column("employment_rate_pct", "고용률 (%)", v => formatNumeric(v, decimal)),
    column("employed_thousands", "취업자 (천 명)", v => formatNumeric(v, number)),
    column("population_15plus_thousands", "15세 이상 (천 명)", v => formatNumeric(v, number)),
    column("rate_yoy_pp", "고용률 증감 (%p)", v => delta(v, "", decimal)),
    column("employed_yoy_thousands", "취업자 증감 (천 명)", v => delta(v, "", number))
  ]);
  if (state.tab === "age") return initial.concat([
    ...ageMetrics.map(m => ({
      key: m.id, label: `${m.label} (%)`, title: `${m.label} 고용률`, value: r => r[m.id],
      display: r => formatNumeric(r[m.id], decimal) + flag(r[m.flag] === 1)
    })),
    { key: "age_gap", label: "고령층−청년 (%p)", title: "두 연령대의 고용률 격차",
      value: ageGap,
      display: row => delta(ageGap(row), "", decimal) + flag(row.youth_rate_rse25 === 1 || row.age_65plus_rate_rse25 === 1)
    },
    column("youth_15_29_employed_persons", "청년 취업자 (명)", v => formatNumeric(v, number)),
    column("age_65plus_employed_persons", "고령 취업자 (명)", v => formatNumeric(v, number))
  ]);
  if (state.tab === "map") {
    const indicator = activeMapIndicator();
    const value = row => mapValue(row, indicator);
    const label = mapLabel(indicator);
    return initial.concat({
      key: "map_value", label: `${label} (${indicator.unit})`, title: label, value,
      display: row => formatMapValue(value(row), indicator) + flag(present(value(row)) && mapFlag(row, indicator))
    });
  }
  const chosen = sectors.find(s => s.id === state.industryMetric);
  const prev = byIndustry.get(previousId(state.period));
  const changeValue = row => industryDelta(row, prev?.get(row.key), chosen.id);
  return initial.concat(
    sectors.map(s => ({
      key: s.id, label: `${s.short} (%)`, title: s.label, value: row => industryShare(row, s.id),
      display: row => formatNumeric(industryShare(row, s.id), decimal) + flag(isFlagged(row, s.id))
    })),
    {
      key: "industry_count", label: `${chosen.short} 취업자 (천 명)`, title: `${chosen.label} 취업자 수`,
      value: row => row[`${chosen.id}_thousands`],
      display: row => formatNumeric(row[`${chosen.id}_thousands`], number) + flag(isFlagged(row, chosen.id))
    },
    {
      key: "industry_delta", label: `${chosen.short} 비중 증감 (%p)`, title: `${chosen.label} 비중의 전년 동기 대비 증감`,
      value: changeValue,
      display: r => delta(changeValue(r), "", decimal) + flag(present(changeValue(r)) && (isFlagged(r, chosen.id) || isFlagged(prev?.get(r.key), chosen.id)))
    }
  );
}

function recordsForTab() {
  if (state.tab === "industry") return byIndustry.get(state.period);
  if (state.tab === "age") return byAge.get(agePeriod);
  if (state.tab === "map") return mapRecords(activeMapIndicator());
  return byEmployment.get(state.period);
}

function filteredRows(columns) {
  const query = state.search.replace(/\s/g, "");
  const rows = cohort(recordsForTab()).filter(r => r.label.replace(/\s/g, "").includes(query));
  const { key, direction } = state.sorts[state.tab];
  const getter = columns.find(c => c.key === key).value;
  return rows.sort((a, b) => {
    const left = getter(a);
    const right = getter(b);
    if (!present(left)) return present(right) ? 1 : ko.compare(a.label, b.label);
    if (!present(right)) return -1;
    const compare = typeof left === "string" ? ko.compare(left, right) : left - right;
    return direction * compare || ko.compare(a.label, b.label);
  });
}

function renderTable() {
  const columns = columnsForTab();
  const sorted = state.sorts[state.tab];
  const rows = filteredRows(columns);
  el("columns").innerHTML = `<tr>${columns.map(c => {
    const active = sorted.key === c.key;
    return `<th scope="col"${active ? ` aria-sort="${sorted.direction > 0 ? "ascending" : "descending"}"` : ""}>
      <button type="button" data-sort="${c.key}" title="${safe(c.title)}">${safe(c.label)}${active ? ` <span aria-hidden="true">${sorted.direction > 0 ? "↑" : "↓"}</span>` : ""}</button>
    </th>`;
  }).join("")}</tr>`;
  el("results").innerHTML = rows.length ? rows.map(row => `<tr class="${row.key === state.focus ? "selected" : ""}">
    ${columns.map(c => `<td>${c.display(row)}</td>`).join("")}</tr>`).join("") :
    `<tr><td class="empty" colspan="${columns.length}">검색 조건에 맞는 지역이 없습니다.</td></tr>`;
  el("table-count").textContent = `${rows.length}개 지역`;
  document.querySelector('[data-download="filtered"]').disabled = rows.length === 0;
}

function link(url, label) {
  return `<a href="${safe(url)}">${safe(label)}</a>`;
}

function renderSources() {
  el("sources-panel").innerHTML = `<article class="card">
    <h2 class="card-title">분석 기간 및 범위</h2>
    <p class="subtle">고용·산업은 2024년 상반기~2026년 상반기, 연령별 고용은 2026년 상반기를 사용했습니다.</p>
    <h3>비교 단위</h3>
    <p>국가데이터처 보도자료의 16개 시도, 거주지 기준 228개 시군구입니다. 세종은 시군구 보도자료 범위에서 제외되며, 일반구는 상위 시 단위로 집계됩니다. 특광역시의 군은 해당 특광역시에 포함합니다. 계룡시는 통계표 수치를 포함합니다.</p>
    <h3>계산 기준</h3>
    <ul>
      <li>고용률은 해당 연령대 인구 중 취업자의 비율입니다. 분포와 중앙값은 시군구를 같은 비중으로 집계합니다. 가운데 50% 범위는 25~75백분위입니다.</li>
      <li>고용률과 취업자 증감은 국가데이터처의 전년 동기 대비 공표값입니다. 반올림 때문에 화면에 표시된 두 시점 수치의 차이와 다를 수 있습니다.</li>
      <li>산업 비중은 거주지 기준 6개 산업군의 취업자 수를 전체 취업자 수로 나눈 값입니다. 제11차 한국표준산업분류 기준을 맞추기 위해 2024년 산업은 2025년 자료의 전년 동기 비교열을 썼습니다.</li>
      <li>산업 비중 증감과 연령대 고용률 격차는 %p 단위로 표시합니다. 산업 비중은 두 반기 모두 값이 있는 시군구를 비교하며, 계산된 차이가 소수 첫째 자리에서 0.0%p이면 보합입니다.</li>
      <li>‘—’는 공표값이나 비교 자료가 없는 경우입니다. *는 확인된 상대표준오차 25% 이상 공표값을 표시합니다. 연령별 표의 표시는 보도자료 상·하위 표에서 확인된 고용률에 한합니다.</li>
    </ul>
    <h3>지도 경계</h3>
    <p>${safe(boundaries.source.version)} 기준 행정경계를 모든 조사 반기에 공통 적용합니다. 일반구는 상위 시 단위로 통합했습니다. ${link(boundaries.source.provider_url, "통계지리정보서비스(SGIS)")} · ${link(boundaries.source.dataset_url, "가공 데이터 vuski/admdongkor")} · ${link(boundaries.source.license_url, "이용 조건")}</p>
    <h3>파일</h3>
    <div class="downloads">
      <button class="button" type="button" data-download="employment">employment.csv</button>
      <button class="button" type="button" data-download="industry">industry.csv</button>
      <button class="button" type="button" data-download="age">age_employment.csv</button>
    </div>
  </article>
  <article class="card">
    <h2 class="card-title">출처</h2>
    <p class="subtle">국가데이터처 · 지역별고용조사 시군구 주요고용지표 통계표</p>
    <ul>${periods.map(p => `<li>${link(p.report, p.label)} · 조사 ${safe(p.month)} · 공표 ${safe(p.published)}</li>`).join("")}</ul>
    <h3>KOSIS 연령별 공개표</h3>
    <p>${link(meta.age.table, "시군구/연령별 취업자 및 고용률 (전체)")} · ${safe(meta.age.id)}</p>
    <p>수집에 사용한 KOSIS 재게시표는 코리아팩트에서 볼 수 있습니다. ${meta.age.mirrors.map(m => link(m.url, m.label)).join(" · ")}</p>
    <h3>2026년 하반기</h3>
    <p>시군구 주요고용지표는 2027년 2월 공표 예정입니다. ${link(meta.next_release, "국가데이터처 공표 안내")}</p>
  </article>`;
}

function updateFocusOptions() {
  const locations = cohort(byEmployment.get(latest.id));
  if (!locations.some(r => r.key === state.focus)) state.focus = locations[0].key;
  el("focus").innerHTML = locations.map(r => option(r.key, r.label)).join("");
  el("focus").value = state.focus;
}

function renderPanel() {
  document.querySelectorAll("[data-tab]").forEach(button => button.setAttribute("aria-pressed", button.dataset.tab === state.tab));
  const showingSources = state.tab === "sources";
  el("panel").hidden = showingSources;
  el("sources-panel").hidden = !showingSources;
  el("filters").hidden = showingSources;
  if (showingSources) return;

  const isAge = state.tab === "age" || (state.tab === "map" && activeMapIndicator().dataset === "age");
  const period = periodById(isAge ? agePeriod : state.period);
  el("period").value = period.id;
  el("period").disabled = isAge;
  el("filter-note").textContent = isAge
    ? `${period.month} 기준 · 연령별 고용 자료 제공 반기`
    : `${period.month} 기준 · ${period.published} 공표`;
  const records = recordsForTab();
  const allRows = cohort(records);
  const current = records.get(state.focus);
  const renderer = { employment: overviewPanel, industry: industryPanel, age: agePanel, map: mapPanel }[state.tab];
  el("panel").innerHTML = renderer(allRows, current);
  if (state.tab === "industry") el("industry-metric").value = state.industryMetric;
  if (state.tab === "map") {
    el("map-indicator").value = state.mapIndicator;
    const sector = el("map-sector");
    if (sector) sector.value = state.industryMetric;
    drawDistrictMap();
  }
  renderTable();
}

function chooseDistrict(key, originatingClass) {
  state.focus = key;
  el("focus").value = key;
  const scrollTop = document.querySelector(".table-scroll").scrollTop;
  renderPanel();
  document.querySelector(".table-scroll").scrollTop = scrollTop;
  if (originatingClass) {
    document.querySelector(`.${originatingClass}[data-pick="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }
}

function downloadedCsv(filename, rows) {
  const lines = rows.map(row => row.map(value => {
    if (!present(value)) return "";
    return `"${String(value).replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", lines, "\r\n"], { type: "text/csv;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 3000);
}

function downloadDataset(name) {
  if (name === "filtered") {
    const columns = columnsForTab();
    const id = el("period").value;
    downloadedCsv(`${state.tab}_${id}_filtered.csv`, [
      ["조사 반기", ...columns.map(c => c.label)],
      ...filteredRows(columns).map(r => [periodById(id).label, ...columns.map(c => {
        const value = c.value(r);
        return typeof value === "number" ? round1(value) : value;
      })])
    ]);
    return;
  }
  const dataset = { employment, industry, age }[name];
  downloadedCsv(name === "age" ? "age_employment.csv" : `${name}.csv`, [dataset.fields, ...dataset.rows]);
}

el("latest-period").textContent = latest.label;
el("latest-release").textContent = `${latest.published} 공표`;
el("period").innerHTML = [...periods].reverse().map(p => option(p.id, p.label)).join("");
el("province").innerHTML = option("", "전국") + provinces.map(p => option(p, p)).join("");
updateFocusOptions();
renderSources();
renderPanel();

el("period").addEventListener("change", event => { state.period = event.target.value; renderPanel(); });
el("province").addEventListener("change", event => {
  state.province = event.target.value;
  state.mapZoom = false;
  state.search = "";
  updateFocusOptions();
  renderPanel();
});
el("focus").addEventListener("change", event => { state.focus = event.target.value; renderPanel(); });
el("panel").addEventListener("change", event => {
  const { id, value } = event.target;
  if (id === "industry-metric" || id === "map-sector") {
    state.industryMetric = value;
  } else if (id === "map-indicator") {
    state.mapIndicator = value;
    state.sorts.map = { key: "map_value", direction: -1 };
  } else return;
  renderPanel();
  el(id).focus({ preventScroll: true });
});
el("panel").addEventListener("input", event => {
  if (event.target.id !== "search") return;
  state.search = event.target.value;
  renderTable();
});

el("content").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { tab, control, value, pick, sort, download, mapZoom } = button.dataset;
  if (tab && tab !== state.tab) {
    state.tab = tab;
    state.search = "";
    if (tab === "map" || globalThis.location?.hash === "#map") {
      globalThis.history?.replaceState(null, "", tab === "map" ? "#map" : "#content");
    }
    renderPanel();
  } else if (mapZoom !== undefined) {
    state.mapZoom = !state.mapZoom;
    renderPanel();
    document.querySelector("[data-map-zoom]")?.focus({ preventScroll: true });
  } else if (control) {
    state[control] = value;
    state.sorts[state.tab] = { key: value, direction: -1 };
    renderPanel();
    document.querySelector(`[data-control="${control}"][data-value="${value}"]`)?.focus({ preventScroll: true });
  } else if (pick) {
    chooseDistrict(pick, button.classList.contains("row-select") ? "row-select" : "chart-select");
  } else if (sort) {
    const current = state.sorts[state.tab];
    const numericDefault = sort === "province" || sort === "district" ? 1 : -1;
    state.sorts[state.tab] = { key: sort, direction: current.key === sort ? -current.direction : numericDefault };
    renderTable();
    document.querySelector(`[data-sort="${sort}"]`)?.focus({ preventScroll: true });
  } else if (download) {
    downloadDataset(download);
  }
});
