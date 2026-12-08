import { heatmap, hitPoint, lineChart } from "./plots.js";
import { COLORS } from "./theme.js";

const priors = { gaussian: "Gaussian", gmm: "GMM" };
const models = { cfm: "CFM", oracle: "Oracle" };
const priorColors = { gaussian: COLORS.gaussian, gmm: COLORS.gmm };
const modelColors = { cfm: COLORS.gaussian, oracle: COLORS.oracle };
const metrics = {
  history: "학습 곡선", error: "평균 제곱 오차", overlap: "상위 20% overlap",
  spearman: "Spearman ρ", quintile: "분산 구간별 오차", variance: "평균 분산",
};
const measureText = {
  overlap: "분산 상위 20% 중 오차도 상위 20%인 비율. 점선은 두 순위가 독립일 때의 기준값 20%.",
  error: "Held-out 평균 제곱 오차. 곡선은 seed 평균, ±는 seed 간 표준편차.",
  variance: "Held-out 표본의 평균 conditional velocity variance.",
  spearman: "분산과 제곱 오차의 순위 상관. 양수일수록 두 값이 함께 커지는 경향.",
  quintile: "분산이 낮은 순서로 나눈 구간의 평균 제곱 오차.",
  history: "평가 표본마다 고정한 시각에서 측정한 held-out 오차. 로그 세로축.",
};
const rangeLabels = Array.from({ length: 5 }, (_, q) => `${q * 20}–${(q + 1) * 20}%`);

function number(value, decimals = 4) {
  if (!Number.isFinite(value)) return "—";
  if (value !== 0 && Math.abs(value) < 10 ** -decimals) return value.toExponential(1);
  return value.toFixed(decimals);
}
function percent(value) {
  return Number.isFinite(value) ? `${(100 * value).toFixed(1)}%` : "—";
}
function axisNumber(value) {
  return Number.isFinite(value) ? Number(value.toPrecision(2)).toString() : "—";
}
function clear(canvas) {
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}
function coordinate(axis, point, time) {
  return `t = ${time.toFixed(2)} · x = (${axis[point.ix]}, ${axis[point.iy]})`;
}
function niceTop(value) {
  if (!(value > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  return unit * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(v => v >= value / unit);
}
function quintileNote(rows, timeIndex) {
  const values = Object.keys(models).flatMap(name => rows[name][timeIndex].quintile_error);
  if (values.every(value => !Number.isFinite(value))) return "이 시점은 분산이 일정해 구간을 나눌 수 없다.";
  if (values.some(value => !Number.isFinite(value))) return "— 분산 값의 동률로 비어 있는 구간.";
  return "";
}
function quintileTable(rows, timeIndex, time) {
  const table = document.createElement("table"); table.className = "model-quintile-table";
  const caption = table.createCaption(); caption.textContent = `t = ${time.toFixed(2)} · 분산 구간별 평균 제곱 오차`;
  const head = table.createTHead().insertRow();
  for (const name of ["분산 분위", "CFM", "Oracle"]) {
    const th = document.createElement("th"); th.scope = "col"; th.textContent = name; head.append(th);
  }
  const body = table.createTBody();
  for (let q = 0; q < 5; q++) {
    const row = body.insertRow(), th = document.createElement("th"); th.scope = "row";
    th.textContent = rangeLabels[q]; row.append(th);
    for (const name of Object.keys(models)) row.insertCell().textContent = number(rows[name][timeIndex].quintile_error[q]);
  }
  return table;
}

export function createModelScene(host, controls) {
  host.innerHTML = `
    <div class="model-workbench">
      <div class="model-toolbar">
        <div class="model-chooser">
          <span>Prior</span>
          <div class="model-prior-choice" aria-label="학습 모델의 prior" role="group">
            <button type="button" data-prior="gaussian" aria-pressed="false">Gaussian</button>
            <button type="button" data-prior="gmm" aria-pressed="true">GMM</button>
          </div>
        </div>
        <div class="model-presets" role="group" aria-label="시점 비교">
          <span>비교 시점</span>
          <button type="button" data-model-preset="0.5" aria-pressed="false">GMM · t=0.50</button>
          <button type="button" data-model-preset="0.8" aria-pressed="false">GMM · t=0.80</button>
        </div>
      </div>
      <div class="model-primary">
        <section class="model-quintile-view" aria-labelledby="model-quintile-title">
          <div class="model-primary-heading">
            <div><h3 id="model-quintile-title">분산 구간별 학습 오차</h3></div>
            <div class="model-legend" aria-label="모델 범례"><span><i class="cfm"></i>CFM</span><span><i class="oracle"></i>Oracle</span></div>
          </div>
          <div class="model-chart-label"><span>평균 제곱 오차</span><span data-ui="bar-scale"></span></div>
          <div class="model-quintile-chart" role="img" aria-label="분산 구간별 학습 오차" data-ui="bar-chart">
            <div class="model-y-axis" aria-hidden="true" data-ui="bar-ticks"></div>
            <div class="model-quintile-plot">
              <div class="model-grid-lines" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
              <div class="model-bar-groups" aria-hidden="true">${rangeLabels.map((range, q) => `
                <div class="model-bar-group"><div class="model-bar-pair">
                  <span class="model-bar cfm" data-bar="cfm-${q}"></span>
                  <span class="model-bar oracle" data-bar="oracle-${q}"></span>
                </div><span class="model-quintile-label">${range}</span></div>`).join("")}
              </div>
            </div>
          </div>
          <div class="model-low-high"><span>분산이 작은 표본</span><span>분산이 큰 표본</span></div>
          <p class="model-missing-note" data-ui="quintile-note" role="status" hidden></p>
          <details class="model-data-table"><summary>막대 수치</summary><div data-ui="primary-table"></div></details>
        </section>
        <section class="model-overlap-view" aria-labelledby="model-overlap-title">
          <h3 id="model-overlap-title">큰 분산과 큰 오차가 겹치는 비율</h3>
          <p>분산 상위 20% 중 오차도 상위 20%</p>
          <div class="model-overlap-rows">${Object.entries(models).map(([name, label]) => `
            <div class="model-overlap-row"><div class="model-overlap-reading"><span><i class="${name}"></i>${label}</span><strong data-ui="overlap-${name}">—</strong></div>
              <div class="model-overlap-track" aria-hidden="true"><span class="model-overlap-fill ${name}" data-ui="overlap-bar-${name}"></span><i class="model-independence-line"></i></div>
            </div>`).join("")}
          </div>
          <div class="model-overlap-axis" aria-hidden="true"><span>0%</span><span>20%</span><span>100%</span></div>
          <p class="model-overlap-reference"><i></i>두 순위가 독립일 때 20%</p>
          <p class="model-overlap-missing" data-ui="overlap-note" hidden>분산이 일정해 순위를 정의할 수 없다.</p>
        </section>
      </div>
      <div class="model-primary-foot">
        <p data-ui="sample-size"></p>
        <details class="model-definition"><summary>학습 target: CFM <i>U</i> · Oracle <i>v</i><sup>∗</sup></summary>
          <p><i>U</i> = <i>X</i><sub>1</sub> − <i>X</i><sub>0</sub>. <i>v</i><sup>∗</sup>(<i>x</i>, <i>t</i>) = 𝔼[<i>U</i> | <i>X</i><sub>t</sub> = <i>x</i>]. Oracle도 <i>v</i><sup>∗</sup>를 target으로 학습한 MLP이므로 오차가 남는다. 모든 오차는 ‖<i>v</i><sub>θ</sub> − <i>v</i><sup>∗</sup>‖².</p>
        </details>
      </div>
      <details class="model-details" id="model-spatial" data-ui="spatial">
        <summary><span>위치별 오차</span><span class="model-detail-hint">선택 좌표에서 비교</span></summary>
        <div class="model-detail-body">
          <div class="model-spatial-toolbar"><output class="model-coordinates" data-ui="coordinates"></output><span>지도 클릭 · 방향키로 위치 이동</span></div>
          <div class="model-map-grid" data-ui="maps">
            <figure class="plot-panel model-plot model-variance-plot">
              <figcaption class="plot-heading"><strong>Conditional variance</strong><span class="model-map-kind">V(x, t)</span></figcaption>
              <canvas data-ui="variance-map" class="model-square" tabindex="0" aria-label="선택한 prior의 variance 지도. 클릭하거나 방향키로 점을 선택한다."></canvas>
              <div class="model-map-reading"><span>선택 위치의 분산</span><strong data-ui="variance-value">—</strong></div>
              <div class="model-scale"><span>0</span><span class="model-ramp variance"></span><span data-ui="variance-max">—</span></div>
            </figure>
            <figure class="plot-panel model-plot">
              <figcaption class="plot-heading"><strong>CFM</strong><span class="model-map-kind">Squared error</span></figcaption>
              <canvas class="model-square" data-ui="cfm-map" tabindex="0" aria-label="CFM의 exact velocity에 대한 제곱 오차 지도. 클릭하거나 방향키로 점을 선택한다."></canvas>
              <div class="model-map-reading"><span>선택 위치의 오차</span><strong data-ui="cfm-value">—</strong></div>
              <div class="model-scale"><span>0</span><span class="model-ramp"></span><span data-ui="cfm-max">—</span></div>
            </figure>
            <figure class="plot-panel model-plot">
              <figcaption class="plot-heading"><strong>Oracle baseline</strong><span class="model-map-kind">Squared error</span></figcaption>
              <canvas class="model-square" data-ui="oracle-map" tabindex="0" aria-label="학습한 oracle baseline의 exact velocity에 대한 제곱 오차 지도. 클릭하거나 방향키로 점을 선택한다."></canvas>
              <div class="model-map-reading"><span>선택 위치의 오차</span><strong data-ui="oracle-value">—</strong></div>
              <div class="model-scale"><span>0</span><span class="model-ramp"></span><span data-ui="oracle-max">—</span></div>
            </figure>
          </div>
          <div class="model-map-caption"><p data-ui="verdict" role="status"></p><p data-ui="map-method"></p></div>
        </div>
      </details>
      <details class="model-details" data-ui="statistics">
        <summary><span>학습 곡선·통계</span><span class="model-detail-hint">시점별 지표와 seed 비교</span></summary>
        <div class="model-detail-body model-evaluation">
          <div class="model-eval-bar"><p class="model-subtitle" data-ui="stat-sample-size"></p>
            <div class="model-metric-inputs">
              <label>평가 지표<select data-ui="metric">${Object.entries(metrics).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
              <label data-ui="seed-label">학습 seed<select data-ui="seed"><option value="mean">Seed 평균</option></select></label>
            </div>
          </div>
          <div class="model-eval-summary" data-ui="summary"></div>
          <canvas class="model-line-chart" data-ui="curve" role="img" aria-label="평가 지표 곡선"></canvas>
          <div data-ui="quintiles" hidden></div>
          <p data-ui="method" class="model-method"></p>
        </div>
      </details>
    </div>`;

  const ui = Object.fromEntries([...host.querySelectorAll("[data-ui]")].map(el => [el.dataset.ui, el]));
  const bars = Object.fromEntries([...host.querySelectorAll("[data-bar]")].map(el => [el.dataset.bar, el]));
  let ctx, prior = "gmm", limitIndex, barLimit = 1;
  host.style.setProperty("--model-cfm", modelColors.cfm);
  host.style.setProperty("--model-oracle", modelColors.oracle);
  const redraw = () => { if (ctx) render(ctx); };
  for (const button of host.querySelectorAll("[data-prior]")) {
    button.addEventListener("click", () => { prior = button.dataset.prior; redraw(); });
  }
  for (const button of host.querySelectorAll("[data-model-preset]")) {
    button.addEventListener("click", () => {
      if (!ctx?.modelIndex) return;
      const t = Number(button.dataset.modelPreset);
      const timeIndex = ctx.modelIndex.times.findIndex(value => Math.abs(value - t) < 1e-8);
      if (timeIndex < 0) return;
      prior = "gmm"; controls.setTime(timeIndex); redraw();
    });
  }
  ui.metric.addEventListener("change", redraw);
  ui.seed.addEventListener("change", redraw);
  for (const detail of [ui.spatial, ui.statistics]) {
    detail.addEventListener("toggle", () => { if (detail.open) redraw(); });
  }

  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] };
  for (const key of ["variance-map", "cfm-map", "oracle-map"]) {
    const canvas = ui[key];
    canvas.addEventListener("click", event => {
      if (!ctx?.localIndex) return;
      const point = hitPoint(canvas, event, ctx.localIndex.axis.length);
      if (point) controls.setPoint(point);
    });
    canvas.addEventListener("keydown", event => {
      if (!ctx?.localIndex || !directions[event.key]) return;
      event.preventDefault();
      const [dx, dy] = directions[event.key], max = ctx.localIndex.axis.length - 1;
      const clamp = value => Math.max(0, Math.min(max, value));
      controls.setPoint({ ix: clamp(ctx.point.ix + dx), iy: clamp(ctx.point.iy + dy) });
    });
  }

  // The primary view uses prior and time only. Spatial selection has no role in these held-out statistics.
  function primaryView() {
    const { modelIndex: index, time, timeIndex } = ctx, rows = index.metrics[prior];
    if (limitIndex !== index) {
      const values = Object.values(index.metrics).flatMap(p => Object.values(p).flatMap(m => m.flatMap(row => row.quintile_error))).filter(Number.isFinite);
      barLimit = niceTop(Math.max(0, ...values)); limitIndex = index;
      ui["bar-ticks"].replaceChildren(...[1, 2 / 3, 1 / 3, 0].map((part, i) => {
        const tick = document.createElement("span"); tick.style.top = `${i * 100 / 3}%`; tick.textContent = axisNumber(part * barLimit); return tick;
      }));
    }
    ui["bar-scale"].textContent = `0–${axisNumber(barLimit)} 고정`;
    const missing = quintileNote(rows, timeIndex);
    ui["quintile-note"].textContent = missing; ui["quintile-note"].hidden = !missing;
    const descriptions = [];
    for (const [name, label] of Object.entries(models)) {
      const row = rows[name][timeIndex];
      row.quintile_error.forEach((value, q) => {
        const bar = bars[`${name}-${q}`], exists = Number.isFinite(value);
        bar.style.height = exists ? `${100 * value / barLimit}%` : "0%";
        bar.dataset.missing = String(!exists);
        bar.title = `${label} · ${rangeLabels[q]}: ${number(value)}`;
      });
      descriptions.push(`${label}: ${row.quintile_error.map(value => number(value)).join(", ")}`);
      const overlap = row.top20_overlap;
      ui[`overlap-${name}`].textContent = percent(overlap);
      ui[`overlap-bar-${name}`].style.width = Number.isFinite(overlap) ? `${overlap * 100}%` : "0%";
      ui[`overlap-bar-${name}`].dataset.missing = String(!Number.isFinite(overlap));
    }
    ui["bar-chart"].setAttribute("aria-label", `${priors[prior]} t=${time.toFixed(2)}. 분산 분위 0–20, 20–40, 40–60, 60–80, 80–100% 순서. ${descriptions.join(". ")}${missing ? `. ${missing}` : ""}`);
    ui["overlap-note"].hidden = Object.keys(models).some(name => Number.isFinite(rows[name][timeIndex].top20_overlap));
    ui["primary-table"].replaceChildren(quintileTable(rows, timeIndex, time));
    ui["sample-size"].textContent = `Held-out ${index.holdout_size.toLocaleString()}쌍 · ${index.seeds.length} seeds 평균`;
    for (const button of host.querySelectorAll("[data-model-preset]")) {
      button.setAttribute("aria-pressed", String(prior === "gmm" && Math.abs(time - Number(button.dataset.modelPreset)) < 1e-8));
    }
  }

  function varianceMap() {
    const { fieldFrame, localIndex, point } = ctx, field = fieldFrame?.[prior];
    if (!field) {
      clear(ui["variance-map"]); ui["variance-value"].textContent = "—"; ui["variance-max"].textContent = "—";
      return;
    }
    const limit = Math.max(...fieldFrame.gaussian.variance, ...fieldFrame.gmm.variance) || 1;
    const value = field.variance[point.iy * localIndex.axis.length + point.ix];
    ui["variance-value"].textContent = number(value, 3);
    ui["variance-max"].textContent = axisNumber(limit);
    heatmap(ui["variance-map"], localIndex.axis, field.variance, { limit, point, color: priorColors[prior] });
  }

  function errorMaps() {
    const { modelIndex, errorFrame, point } = ctx;
    const comparison = errorFrame?.errors[prior], i = point.iy * modelIndex.axis.length + point.ix;
    ui["map-method"].textContent = `오차 지도: ${modelIndex.seeds.length} seeds 평균 · 공통 색상 범위 · 상한 이상은 같은 색`;
    for (const name of Object.keys(models)) {
      const canvas = ui[`${name}-map`];
      if (comparison) {
        heatmap(canvas, modelIndex.axis, comparison[name], { limit: modelIndex.color_max, point, color: COLORS.gaussian });
        ui[`${name}-value`].textContent = number(comparison[name][i]);
      } else {
        clear(canvas); ui[`${name}-value`].textContent = "—";
      }
      ui[`${name}-max`].textContent = `≥ ${number(modelIndex.color_max, 3)}`;
    }
    if (!comparison) {
      ui.verdict.textContent = ctx.error ? "오차 지도를 읽지 못했다." : "오차 지도 로딩 중…";
      return;
    }
    const cfm = comparison.cfm[i], oracle = comparison.oracle[i];
    ui.verdict.textContent = cfm === oracle ? "선택 위치: 두 모델의 오차가 같다." :
      `선택 위치: ${models[cfm > oracle ? "cfm" : "oracle"]}의 오차가 더 크다.`;
  }

  function evaluation() {
    const { modelIndex: index, time, timeIndex } = ctx;
    const stat = ui.metric.value, isHistory = stat === "history", isQuintile = stat === "quintile";
    const rows = index.metrics[prior], seeds = index.seeds;
    if (ui.seed.options.length === 1) for (const seed of seeds) ui.seed.add(new Option(String(seed), String(seed)));
    ui["seed-label"].hidden = !isHistory; ui.curve.hidden = isQuintile; ui.quintiles.hidden = !isQuintile;
    ui["stat-sample-size"].textContent = `${priors[prior]} · Held-out ${index.holdout_size.toLocaleString()}쌍`;
    ui.method.textContent = measureText[stat]; ui.summary.replaceChildren();
    const readout = (label, value, color, note = "", dashed = false) => {
      const item = document.createElement("div"), caption = document.createElement("span"), val = document.createElement("strong");
      item.className = "model-stat";
      const marker = document.createElement("i"); marker.style.borderColor = color;
      if (dashed) marker.style.borderTopStyle = "dashed";
      caption.append(marker, document.createTextNode(label)); val.textContent = value; item.append(caption, val);
      if (note) { const small = document.createElement("small"); small.textContent = note; item.append(small); }
      ui.summary.append(item);
    };
    if (isQuintile) {
      ui.quintiles.replaceChildren(quintileTable(rows, timeIndex, time));
      const note = quintileNote(rows, timeIndex);
      if (note) ui.method.textContent += ` ${note}`;
      return;
    }

    let x = index.times, series, selected = time, formatY = axisNumber, reference, yDomain;
    let yLabel, xLabel = "t", formatValue = value => number(value, 4);
    if (isHistory) {
      const history = index.training_history;
      x = history.epochs; xLabel = "epoch"; yLabel = "error"; selected = undefined;
      const chosen = ui.seed.value === "mean" ? seeds : [Number(ui.seed.value)];
      series = Object.entries(models).map(([name, label]) => {
        const values = x.map((_, epoch) => chosen.reduce((sum, seed) => sum + history.mean_error[prior][seed][name][epoch], 0) / chosen.length);
        readout(label, number(values.at(-1)), modelColors[name], `epoch ${x.at(-1)}`, name === "oracle");
        return { values: values.map(v => Math.log10(Math.max(1e-14, v))), color: modelColors[name], dashed: name === "oracle" };
      });
      const all = series.flatMap(s => s.values);
      yDomain = [Math.floor(Math.min(...all)), Math.ceil(Math.max(...all))];
      if (yDomain[0] === yDomain[1]) yDomain[1] += 1;
      formatY = value => axisNumber(10 ** value);
    } else if (stat === "variance") {
      const values = index.heldout_mean_variance[prior], color = priorColors[prior];
      series = [{ values, color }]; yLabel = "V";
      readout("평균 V", number(values[timeIndex], 3), color, `t = ${time.toFixed(2)}`);
    } else {
      const key = { overlap: "top20_overlap", error: "mean_error", spearman: "spearman" }[stat];
      yLabel = { overlap: "overlap", error: "error", spearman: "ρ" }[stat];
      if (stat === "overlap") { formatValue = percent; formatY = value => Math.round(100 * value) + "%"; yDomain = [0, 1]; reference = .2; }
      if (stat === "spearman") { yDomain = [-1, 1]; reference = 0; }
      series = Object.entries(models).map(([name, label]) => {
        const values = rows[name].map(row => row[key]);
        const note = stat === "error" ? `± ${number(rows[name][timeIndex].sd_error)} · seed SD` : `t = ${time.toFixed(2)}`;
        readout(label, formatValue(values[timeIndex]), modelColors[name], note, name === "oracle");
        return { values, color: modelColors[name], dashed: name === "oracle" };
      });
      if (rows.cfm[timeIndex][key] == null) ui.method.textContent += " 이 시점은 V가 일정해 순위가 정의되지 않는다.";
    }
    ui.curve.setAttribute("aria-label", `${priors[prior]}의 ${metrics[stat]}. ${ui.method.textContent}`);
    lineChart(ui.curve, { x, series, selected, xLabel, yLabel, yDomain, reference, formatY });
  }

  function render(next) {
    ctx = next;
    if (!ctx?.localIndex || !ctx.modelIndex || !ctx.point) return;
    for (const button of host.querySelectorAll("[data-prior]")) button.setAttribute("aria-pressed", String(button.dataset.prior === prior));
    host.style.setProperty("--model-prior", priorColors[prior]);
    ui.coordinates.textContent = `${priors[prior]} · ${coordinate(ctx.localIndex.axis, ctx.point, ctx.time)}`;
    ui.maps.setAttribute("aria-busy", String(!ctx.fieldFrame || !ctx.errorFrame));
    primaryView();
    if (ui.spatial.open) { varianceMap(); errorMaps(); }
    if (ui.statistics.open) evaluation();
  }
  function openSpatial() {
    ui.spatial.open = true;
    redraw();
    return ui.spatial;
  }
  return { render, openSpatial };
}
