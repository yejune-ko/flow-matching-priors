import { heatmap, hitPoint, lineChart } from "./plots.js";

const priors = { gaussian: "Gaussian", gmm: "GMM" };
const models = { cfm: "CFM", oracle: "Oracle baseline" };
const modelColors = { cfm: "#355574", oracle: "#936047" };
const errorColor = "#41647a";
const metrics = {
  overlap: "상위 20% overlap", error: "평균 제곱 오차", variance: "평균 variance",
  spearman: "Spearman ρ", quintile: "Variance 분위별 오차", history: "학습 곡선",
};
const measureText = {
  overlap: "Variance 상위 20% 표본 중 오차도 상위 20%인 비율. 두 순위가 독립일 때 기준값은 20%이다.",
  error: "각 시점의 held-out 표본에서 exact velocity에 대한 제곱 오차를 평균한다.",
  variance: "같은 시각의 held-out 표본에서 conditional velocity variance를 평균한다.",
  spearman: "각 시점의 held-out 표본에서 variance와 제곱 오차의 순위 상관을 구한다.",
  quintile: "선택한 시각의 held-out 표본을 variance 순서로 나눠 각 구간의 평균 제곱 오차를 비교한다.",
  history: "표본마다 고정한 시각에서 epoch별 held-out 오차를 측정한다. 세로축은 로그 스케일이다.",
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
  return `t = ${time.toFixed(2)} · (x, y) = (${axis[point.ix]}, ${axis[point.iy]})`;
}

export function createModelScene(host, controls) {
  host.innerHTML = `
    <div class="model-workbench">
      <div class="model-toolbar">
        <div class="model-chooser"><span>Prior</span><div class="segmented" aria-label="학습 모델의 prior" role="group">
          <button type="button" data-prior="gaussian" aria-pressed="true">Gaussian</button>
          <button type="button" data-prior="gmm" aria-pressed="false">GMM</button>
        </div></div>
        <output class="model-coordinates" data-ui="coordinates"></output>
      </div>
      <div class="model-stage" data-ui="prediction">
        <figure class="plot-panel model-plot">
          <figcaption class="plot-heading"><strong>Conditional variance</strong><span class="model-value" data-ui="variance-value">—</span></figcaption>
          <canvas data-ui="variance-map" class="model-square" tabindex="0" aria-label="선택한 prior의 variance 지도. 클릭하거나 방향키로 점을 선택한다."></canvas>
          <div class="model-scale"><span>0</span><span class="model-ramp variance"></span><span data-ui="variance-max">—</span></div>
        </figure>
        <div class="plot-panel model-question">
          <h3>어느 모델의 오차가<br>더 클까?</h3>
          <p>CFM은 endpoint pair의 속도 <i>U</i>를, oracle은 exact velocity <i>v</i><sup>∗</sup>를 학습한다.</p>
          <div class="model-guess" role="group" aria-label="오차가 더 클 것으로 예상하는 모델">
            <button type="button" data-guess="cfm" aria-pressed="false">CFM</button>
            <button type="button" data-guess="oracle" aria-pressed="false">Oracle baseline</button>
          </div>
          <button type="button" data-ui="reveal" class="model-reveal" aria-controls="learned-map-results">오차 지도 보기</button>
        </div>
      </div>
      <div id="learned-map-results" data-ui="results" hidden>
        <div class="model-results-bar"><p data-ui="verdict" role="status"></p><button type="button" class="model-reset" data-ui="reset">다시 예측</button></div>
        <div class="plot-pair model-map-pair">
          <figure class="plot-panel model-plot"><figcaption class="plot-heading"><strong>CFM</strong><span class="model-value" data-ui="cfm-value">—</span></figcaption><canvas class="model-square" data-ui="cfm-map" tabindex="0" aria-label="CFM 오차 지도. 클릭하거나 방향키로 점을 선택한다."></canvas></figure>
          <figure class="plot-panel model-plot"><figcaption class="plot-heading"><strong>Oracle baseline</strong><span class="model-value" data-ui="oracle-value">—</span></figcaption><canvas class="model-square" data-ui="oracle-map" tabindex="0" aria-label="Oracle 오차 지도. 클릭하거나 방향키로 점을 선택한다."></canvas></figure>
        </div>
        <div class="model-error-legend"><span>‖v<sub>θ</sub> − v<sup>∗</sup>‖² · 3 seeds 평균</span><div class="model-scale"><span>0</span><span class="model-ramp"></span><span data-ui="error-max"></span></div></div>
        <section class="plot-panel model-evaluation" aria-labelledby="model-evaluation-title">
          <div class="model-eval-bar">
            <div><h3 id="model-evaluation-title">Held-out 통계</h3><span class="model-subtitle" data-ui="sample-size"></span></div>
            <div class="model-metric-inputs">
              <select data-ui="metric" aria-label="평가 지표">${Object.entries(metrics).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
              <select data-ui="seed" aria-label="학습 곡선 seed" hidden><option value="mean">Seed 평균</option></select>
            </div>
          </div>
          <div class="model-eval-summary" data-ui="summary"></div>
          <canvas class="model-line-chart" data-ui="curve" aria-label="평가 지표 곡선"></canvas>
          <div data-ui="quintiles" hidden></div>
          <p data-ui="method" class="model-method"></p>
        </section>
      </div>
    </div>`;

  const ui = Object.fromEntries([...host.querySelectorAll("[data-ui]")].map(el => [el.dataset.ui, el]));
  let ctx, prior = "gaussian", revealed = false, guess = null, guessAt = "";

  const selection = () => `${prior}/${ctx.timeIndex}/${ctx.point.ix}/${ctx.point.iy}`;
  const redraw = () => { if (ctx) render(ctx); };
  const updateButtons = (attr, value) => host.querySelectorAll(`[data-${attr}]`).forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset[attr] === value));
  });
  for (const button of host.querySelectorAll("[data-prior]")) {
    button.onclick = () => { prior = button.dataset.prior; redraw(); };
  }
  for (const button of host.querySelectorAll("[data-guess]")) {
    button.onclick = () => {
      if (!ctx) return;
      guess = guess === button.dataset.guess ? null : button.dataset.guess;
      guessAt = selection();
      redraw();
    };
  }
  ui.reveal.onclick = () => {
    revealed = true;
    redraw();
    ui.reset.focus({ preventScroll: true });
  };
  ui.reset.onclick = () => {
    revealed = false; guess = null;
    redraw();
    ui.reveal.focus({ preventScroll: true });
  };
  ui.metric.onchange = redraw;
  ui.seed.onchange = redraw;

  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] };
  for (const key of ["variance-map", "cfm-map", "oracle-map"]) {
    const canvas = ui[key];
    canvas.onclick = event => {
      if (!ctx?.localIndex) return;
      const point = hitPoint(canvas, event, ctx.localIndex.axis.length);
      if (point) controls.setPoint(point);
    };
    canvas.onkeydown = event => {
      if (!ctx?.localIndex || !directions[event.key]) return;
      event.preventDefault();
      const [dx, dy] = directions[event.key], max = ctx.localIndex.axis.length - 1;
      const clamp = value => Math.max(0, Math.min(max, value));
      controls.setPoint({ ix: clamp(ctx.point.ix + dx), iy: clamp(ctx.point.iy + dy) });
    };
  }

  function predictionView() {
    const { fieldFrame, localIndex, point } = ctx, field = fieldFrame?.[prior];
    if (!field) {
      clear(ui["variance-map"]); ui["variance-value"].textContent = "—"; ui["variance-max"].textContent = "—";
      return;
    }
    const limit = Math.max(...fieldFrame.gaussian.variance, ...fieldFrame.gmm.variance) || 1;
    const value = field.variance[point.iy * localIndex.axis.length + point.ix];
    ui["variance-value"].textContent = `V = ${number(value, 3)}`;
    ui["variance-max"].textContent = axisNumber(limit);
    heatmap(ui["variance-map"], localIndex.axis, field.variance, { limit, point, color: "#285c5a" });
  }

  function errorMaps() {
    const { modelIndex, errorFrame, point } = ctx;
    const comparison = errorFrame?.errors[prior];
    const i = point.iy * modelIndex.axis.length + point.ix;
    for (const name of Object.keys(models)) {
      const canvas = ui[`${name}-map`];
      if (comparison) {
        heatmap(canvas, modelIndex.axis, comparison[name], { limit: modelIndex.color_max, point, color: errorColor });
        ui[`${name}-value`].textContent = `E = ${number(comparison[name][i])}`;
      } else {
        clear(canvas); ui[`${name}-value`].textContent = "—";
      }
    }
    ui["error-max"].textContent = `≥ ${number(modelIndex.color_max, 3)}`;
    if (!comparison) { ui.verdict.textContent = ctx.error ? "오차 지도를 읽지 못했다." : "오차 지도를 불러오는 중…"; return; }
    const bigger = comparison.cfm[i] > comparison.oracle[i] ? "cfm" : "oracle";
    const tied = comparison.cfm[i] === comparison.oracle[i];
    const expected = guess ? `예상 ${models[guess]} · ` : "";
    ui.verdict.textContent = expected + (tied ? "이 점에서 두 모델의 오차가 같다." : `이 점에서는 ${models[bigger]}의 오차가 더 크다.`);
  }

  // 지도는 격자점별 seed 평균을, 아래 곡선은 평가용 endpoint 표본의 통계를 표시한다.
  function evaluation() {
    const { modelIndex: index, time, timeIndex } = ctx;
    const stat = ui.metric.value, isHistory = stat === "history", isQuintile = stat === "quintile";
    const rows = index.metrics[prior], seeds = index.seeds;
    if (ui.seed.options.length === 1) for (const seed of seeds) ui.seed.add(new Option(String(seed), String(seed)));
    ui.seed.hidden = !isHistory; ui.curve.hidden = isQuintile; ui.quintiles.hidden = !isQuintile;
    ui["sample-size"].textContent = `${priors[prior]} · ${index.holdout_size.toLocaleString()}쌍`;
    ui.method.textContent = measureText[stat];
    ui.summary.replaceChildren();

    const readout = (label, value, color) => {
      const item = document.createElement("span"), val = document.createElement("strong");
      const marker = document.createElement("i"); marker.style.background = color;
      val.textContent = value;
      item.append(marker, document.createTextNode(label), val); ui.summary.append(item);
    };
    if (isQuintile) {
      const table = document.createElement("table"); table.className = "model-quintile-table";
      const head = table.createTHead().insertRow();
      for (const name of ["V 분위", "CFM", "Oracle baseline"]) {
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
        ui.method.textContent = "이 시점에서는 V가 일정해 분위 구간을 정의할 수 없다.";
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
        readout(label, number(values.at(-1)), modelColors[name]);
        return { values: values.map(v => Math.log10(Math.max(1e-14, v))), color: modelColors[name], dashed: name === "oracle" };
      });
      const all = series.flatMap(s => s.values);
      yDomain = [Math.floor(Math.min(...all)), Math.ceil(Math.max(...all))];
      formatY = value => axisNumber(10 ** value);
      ui.method.textContent += ` 표시값은 epoch ${x.at(-1)}의 오차이다.`;
    } else if (stat === "variance") {
      const values = index.heldout_mean_variance[prior], color = prior === "gaussian" ? "#137d77" : "#c46742";
      series = [{ values, color }]; yLabel = "V";
      readout("평균 V", number(values[timeIndex], 3), color);
    } else {
      const key = { overlap: "top20_overlap", error: "mean_error", spearman: "spearman" }[stat];
      yLabel = { overlap: "overlap", error: "error", spearman: "ρ" }[stat];
      if (stat === "overlap") { formatValue = percent; formatY = value => Math.round(100 * value) + "%"; yDomain = [0, 1]; reference = .2; }
      if (stat === "spearman") { yDomain = [-1, 1]; reference = 0; }
      series = Object.entries(models).map(([name, label]) => {
        const values = rows[name].map(row => row[key]);
        readout(label, formatValue(values[timeIndex]), modelColors[name]);
        return { values, color: modelColors[name], dashed: name === "oracle" };
      });
      if (rows.cfm[timeIndex][key] == null)
        ui.method.textContent += " 이 시점에서는 V가 일정해 순위가 정의되지 않는다.";
    }
    ui.curve.setAttribute("aria-label", `${priors[prior]} ${metrics[stat]}`);
    lineChart(ui.curve, { x, series, selected, xLabel, yLabel, yDomain, reference, formatY });
  }

  function render(next) {
    ctx = next;
    if (!ctx?.localIndex || !ctx.modelIndex || !ctx.point) return;
    if (guessAt !== selection()) guess = null;
    updateButtons("prior", prior); updateButtons("guess", guess);
    ui.coordinates.textContent = coordinate(ctx.localIndex.axis, ctx.point, ctx.time);
    ui.prediction.hidden = revealed; ui.results.hidden = !revealed;
    if (revealed) { errorMaps(); evaluation(); }
    else predictionView();
  }
  return { render };
}
