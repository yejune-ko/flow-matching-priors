import { heatmap, hitPoint, lineChart } from "./plots.js";

const priors = { gaussian: "Gaussian", gmm: "GMM" };
const models = { cfm: "CFM", oracle: "Oracle baseline" };
const priorColors = { gaussian: "#3957ed", gmm: "#ed765e" };
const modelColors = { cfm: "#3957ed", oracle: "#8062b5" };
const errorColor = "#3957ed";
const metrics = {
  error: "평균 제곱 오차", overlap: "상위 20% overlap", spearman: "Spearman ρ",
  quintile: "Variance 분위별 오차", variance: "평균 variance", history: "학습 곡선",
};
const measureText = {
  overlap: "Variance 상위 20% 표본 중 오차도 상위 20%인 비율. 두 순위가 독립일 때의 기준값 20%를 점선으로 표시한다.",
  error: "각 시점의 held-out 표본에서 exact velocity에 대한 제곱 오차를 평균한다. 곡선은 seed 평균, ± 표시는 seed 간 표준편차이다.",
  variance: "선택한 prior의 held-out 표본에서 conditional velocity variance를 평균한다. 모델의 예측 오차와는 다른 양이다.",
  spearman: "각 시점에서 variance와 제곱 오차의 순위 상관을 구한다. 0보다 크면 두 값이 함께 커지는 경향이 있다.",
  quintile: "현재 시점의 held-out 표본을 variance가 낮은 순서대로 다섯 구간으로 나눈다. 각 구간에서 exact velocity에 대한 오차를 비교한다.",
  history: "평가 표본마다 고정한 시각에서 epoch별 held-out 오차를 측정한다. 세로축은 로그 스케일이며, 숫자는 마지막 epoch의 오차이다.",
};

function number(value, decimals = 4) {
  if (!Number.isFinite(value)) return "—";
  if (value !== 0 && Math.abs(value) < 10 ** -decimals) return value.toExponential(1);
  return value.toFixed(decimals);
}
function percent(value) {
  return Number.isFinite(value) ? `${(100 * value).toFixed(1)}%` : "—";
}
function axisNumber(value) {
  if (!Number.isFinite(value)) return "—";
  return Number(value.toPrecision(2)).toString();
}
function clear(canvas) {
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}
function coordinate(axis, point, time) {
  return `t = ${time.toFixed(2)} · x = (${axis[point.ix]}, ${axis[point.iy]})`;
}

export function createModelScene(host, controls) {
  host.innerHTML = `
    <div class="model-workbench">
      <div class="model-objectives">
        <article class="model-objective">
          <span class="model-objective-label">CFM</span>
          <p class="model-target"><i>U</i> = <i>X</i><sub>1</sub> − <i>X</i><sub>0</sub></p>
          <p>독립적으로 뽑은 endpoint pair의 속도를 학습한다.</p>
        </article>
        <article class="model-objective oracle">
          <span class="model-objective-label">Oracle baseline</span>
          <p class="model-target"><i>v</i><sup>∗</sup>(<i>x</i>, <i>t</i>) = 𝔼[<i>U</i> | <i>X</i><sub>t</sub> = <i>x</i>]</p>
          <p>해석적으로 계산한 평균 속도를 학습한다. 이 모델에도 학습 오차는 남는다.</p>
        </article>
      </div>
      <div class="model-toolbar">
        <div class="model-chooser">
          <span>출발 분포</span>
          <div class="model-prior-choice" aria-label="학습 모델의 prior" role="group">
            <button type="button" data-prior="gaussian" aria-pressed="true">Gaussian</button>
            <button type="button" data-prior="gmm" aria-pressed="false">GMM</button>
          </div>
        </div>
        <output class="model-coordinates" data-ui="coordinates"></output>
      </div>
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
      <div class="model-map-caption"><span>지도를 클릭하면 같은 위치를 함께 비교한다.</span><span data-ui="map-method"></span></div>
      <div class="model-point-reading">
        <p data-ui="verdict" role="status">오차 지도를 불러오는 중…</p>
        <p>분산 <i>V</i>는 학습 target의 불확실성이고, 오차는 ‖<i>v</i><sub>θ</sub> − <i>v</i><sup>∗</sup>‖²이다. 한 위치의 비교와 전체 표본의 경향을 구분해서 살펴보자.</p>
      </div>
      <section class="model-evaluation" aria-labelledby="model-evaluation-title">
        <div class="model-eval-bar">
          <div><span class="model-kicker">HELD-OUT EVALUATION</span><h3 id="model-evaluation-title">한 점에서 전체 표본으로.</h3><p class="model-subtitle" data-ui="sample-size"></p></div>
          <div class="model-metric-inputs">
            <label>평가 지표<select data-ui="metric">${Object.entries(metrics).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
            <label data-ui="seed-label" hidden>학습 seed<select data-ui="seed"><option value="mean">Seed 평균</option></select></label>
          </div>
        </div>
        <div class="model-eval-summary" data-ui="summary"></div>
        <canvas class="model-line-chart" data-ui="curve" role="img" aria-label="평가 지표 곡선"></canvas>
        <div data-ui="quintiles" hidden></div>
        <p data-ui="method" class="model-method"></p>
      </section>
    </div>`;

  const ui = Object.fromEntries([...host.querySelectorAll("[data-ui]")].map(el => [el.dataset.ui, el]));
  let ctx, prior = "gaussian";
  const redraw = () => { if (ctx) render(ctx); };
  for (const button of host.querySelectorAll("[data-prior]")) {
    button.addEventListener("click", () => { prior = button.dataset.prior; redraw(); });
  }
  ui.metric.addEventListener("change", redraw);
  ui.seed.addEventListener("change", redraw);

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
    const comparison = errorFrame?.errors[prior];
    const i = point.iy * modelIndex.axis.length + point.ix;
    const seedCount = modelIndex.seeds.length;
    ui["map-method"].textContent = `오차 지도: ${seedCount} seeds 평균 · 두 모델에 같은 색상 범위 적용`;
    for (const name of Object.keys(models)) {
      const canvas = ui[`${name}-map`];
      if (comparison) {
        heatmap(canvas, modelIndex.axis, comparison[name], { limit: modelIndex.color_max, point, color: errorColor });
        ui[`${name}-value`].textContent = number(comparison[name][i]);
      } else {
        clear(canvas); ui[`${name}-value`].textContent = "—";
      }
      ui[`${name}-max`].textContent = `≥ ${number(modelIndex.color_max, 3)}`;
    }
    if (!comparison) {
      ui.verdict.textContent = ctx.error ? "이 시점의 오차 지도를 읽지 못했습니다." : "이 시점의 오차 지도를 불러오는 중…";
      return;
    }
    const cfm = comparison.cfm[i], oracle = comparison.oracle[i];
    const bigger = cfm > oracle ? "cfm" : "oracle";
    ui.verdict.textContent = cfm === oracle ? "선택한 위치에서 두 모델의 오차가 같습니다." :
      `선택한 위치에서는 ${models[bigger]}의 오차가 더 큽니다.`;
  }

  // 지도는 격자점별 seed 평균, 아래 곡선은 held-out endpoint 표본의 통계이다.
  function evaluation() {
    const { modelIndex: index, time, timeIndex } = ctx;
    const stat = ui.metric.value, isHistory = stat === "history", isQuintile = stat === "quintile";
    const rows = index.metrics[prior], seeds = index.seeds;
    if (ui.seed.options.length === 1) for (const seed of seeds) ui.seed.add(new Option(String(seed), String(seed)));
    ui["seed-label"].hidden = !isHistory; ui.curve.hidden = isQuintile; ui.quintiles.hidden = !isQuintile;
    ui["sample-size"].textContent = `${priors[prior]} prior · 학습에 쓰지 않은 ${index.holdout_size.toLocaleString()}쌍 · ${seeds.length} seeds`;
    ui.method.textContent = measureText[stat];
    ui.summary.replaceChildren();

    const readout = (label, value, color, note = "", dashed = false) => {
      const item = document.createElement("div"), caption = document.createElement("span"), val = document.createElement("strong");
      item.className = "model-stat";
      const marker = document.createElement("i"); marker.style.borderColor = color;
      if (dashed) marker.style.borderTopStyle = "dashed";
      caption.append(marker, document.createTextNode(label));
      val.textContent = value; item.append(caption, val);
      if (note) { const small = document.createElement("small"); small.textContent = note; item.append(small); }
      ui.summary.append(item);
    };
    if (isQuintile) {
      const table = document.createElement("table"); table.className = "model-quintile-table";
      const caption = table.createCaption(); caption.textContent = `t = ${time.toFixed(2)} · variance가 낮은 구간부터`;
      const head = table.createTHead().insertRow();
      for (const name of ["Variance 구간", "CFM 오차", "Oracle 오차"]) {
        const th = document.createElement("th"); th.scope = "col"; th.textContent = name; head.append(th);
      }
      const body = table.createTBody();
      for (let q = 0; q < 5; q++) {
        const row = body.insertRow(), th = document.createElement("th"); th.scope = "row";
        th.textContent = `${q * 20}–${(q + 1) * 20}%`; row.append(th);
        for (const name of Object.keys(models)) row.insertCell().textContent = number(rows[name][timeIndex].quintile_error[q]);
      }
      ui.quintiles.replaceChildren(table);
      if (rows.cfm[timeIndex].quintile_error.every(value => value == null))
        ui.method.textContent = "이 시점에서는 V가 일정해 분위 구간을 정의할 수 없습니다.";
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
      if (rows.cfm[timeIndex][key] == null)
        ui.method.textContent += " 이 시점에서는 V가 일정해 순위가 정의되지 않습니다.";
    }
    ui.curve.setAttribute("aria-label", `${priors[prior]} prior의 ${metrics[stat]}. ${ui.method.textContent}`);
    lineChart(ui.curve, { x, series, selected, xLabel, yLabel, yDomain, reference, formatY });
  }

  function render(next) {
    ctx = next;
    if (!ctx?.localIndex || !ctx.modelIndex || !ctx.point) return;
    for (const button of host.querySelectorAll("[data-prior]")) {
      button.setAttribute("aria-pressed", String(button.dataset.prior === prior));
    }
    host.style.setProperty("--model-prior", priorColors[prior]);
    ui.coordinates.textContent = coordinate(ctx.localIndex.axis, ctx.point, ctx.time);
    ui.maps.setAttribute("aria-busy", String(!ctx.fieldFrame || !ctx.errorFrame));
    varianceMap(); errorMaps(); evaluation();
  }
  return { render };
}
