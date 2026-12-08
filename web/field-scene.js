import { heatmap, hitPoint, pairVectors } from "./plots.js";
import { COLORS } from "./theme.js";

const PRIORS = ["gaussian", "gmm"];
const NAME = { gaussian: "Gaussian", gmm: "GMM" };
const PAIR_COLORS = [[COLORS.gaussian, COLORS.gmm], ["#386c65", "#976132"]];
const METRICS = {
  variance: "전체 분산", within: "Pair 내부 분산", between: "Pair 사이 분산",
  target_entropy: "Target posterior entropy", density: "밀도와 평균 속도",
};
const num = (value, digits = 3) => (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toFixed(digits).replace(/^-/, "−");
function percent(value) {
  if (value === 0) return "0%";
  if (value < .001) return "<0.1%";
  if (value > .999 && value < 1) return ">99.9%";
  return (value * 100).toFixed(1) + "%";
}
function mapMarkup(key) {
  const title = key === "delta" ? "분산 차이" : NAME[key];
  return `<figure class="field-map" data-map="${key}">
    <figcaption><strong>${title}</strong><span>${key === "delta" ? "ΔV = V<sub>GMM</sub> − V<sub>Gaussian</sub>" : ""}</span></figcaption>
    <canvas tabindex="0" role="group" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" aria-label="${title} 지도. 클릭하거나 방향키로 위치 선택"></canvas>
    ${key === "delta" ? `<div class="field-scale is-signed"><span data-scale="lo"></span><i aria-hidden="true"></i><span data-scale="hi"></span></div><div class="field-sign-key"><span>GMM이 작음</span><span>GMM이 큼</span></div>` : ""}
  </figure>`;
}
function barMarkup(prior) {
  return `<div class="field-bar-row" data-bar="${prior}"><span class="field-bar-name"><i class="field-dot ${prior}" aria-hidden="true"></i>${NAME[prior]}</span>
    <div class="field-bar-track" role="img"><i class="field-bar-within"></i><i class="field-bar-between"></i></div><output class="field-bar-total"></output>
    <span class="field-split-values"></span></div>`;
}
function vectorMarkup(prior) {
  return `<figure class="field-pair-vector" data-vector="${prior}"><figcaption><i class="field-dot ${prior}" aria-hidden="true"></i>${NAME[prior]}<span class="field-cancellation">상쇄율 <output data-cancellation>—</output></span></figcaption><canvas class="field-vector" role="img" aria-label="${NAME[prior]} pair별 평균 속도와 posterior 가중 평균"></canvas><ul class="field-vector-legend" aria-label="${NAME[prior]} component pair와 posterior"></ul></figure>`;
}
function tableMarkup(prior) {
  return `<section class="field-pair" data-pair="${prior}"><h4><i class="field-dot ${prior}" aria-hidden="true"></i>${NAME[prior]}</h4><div class="field-table-wrap"><table><caption class="field-sr-only">${NAME[prior]} component pair 수치</caption><thead><tr><th scope="col">Source / Target</th><th scope="col">Posterior <i>r</i></th><th scope="col">조건부 속도 <i>b</i> (x, y)</th></tr></thead><tbody></tbody><tfoot><tr><th scope="row" colspan="2">가중 평균 v*</th><td></td></tr></tfoot></table></div></section>`;
}
function valuesAt(frame, index, pointIndex, prior) {
  const values = frame[prior], order = index.pair_order[prior];
  const pairs = order.map(([source, target], k) => {
    const i = pointIndex * order.length + k;
    return { label: `S${source + 1}/T${target + 1}`, velocity: [values.pair_velocity[2 * i], values.pair_velocity[2 * i + 1]], weight: values.weights[i], color: PAIR_COLORS[source][target] };
  });
  return { pairs, mean: [values.velocity[2 * pointIndex], values.velocity[2 * pointIndex + 1]], variance: values.variance[pointIndex], within: values.within[pointIndex], between: values.between[pointIndex] };
}
function fillPairRows(body, pairs) {
  body.replaceChildren(...pairs.map(pair => {
    const row = document.createElement("tr"), title = document.createElement("th");
    title.scope = "row"; title.textContent = pair.label; row.append(title);
    const posterior = row.insertCell(), bar = document.createElement("span");
    bar.className = "field-posterior-bar"; bar.style.setProperty("--weight", `${100 * pair.weight}%`); bar.setAttribute("aria-hidden", "true");
    posterior.append(bar, document.createTextNode(percent(pair.weight)));
    row.insertCell().textContent = `(${num(pair.velocity[0], 2)}, ${num(pair.velocity[1], 2)})`;
    return row;
  }));
}

// 방향이 서로 다른 pair들의 속도를 합하면서 사라지는 평균 길이의 비율.
function cancellation(pairs, totalLength) {
  if (totalLength < 1e-12) return "—";
  let vx = 0, vy = 0;
  for (const { weight, velocity } of pairs) {
    vx += weight * velocity[0];
    vy += weight * velocity[1];
  }
  const ratio = Math.max(0, Math.min(1, 1 - Math.hypot(vx, vy) / totalLength));
  return (100 * ratio).toFixed(1) + "%";
}

export function createFieldScene(host, controls) {
  host.innerHTML = `<div class="field-tools">
      <div class="field-examples field-opposition" role="group" aria-label="GMM prior의 속도 방향 예시" hidden><button type="button" data-opposition="opposed" aria-pressed="false">GMM에서 네 쌍이 대립하는 점</button><button type="button" data-opposition="dominant" aria-pressed="false">GMM에서 한 방향이 우세한 점</button></div>
      <label class="field-toggle switch-label"><input type="checkbox" checked><span class="switch" aria-hidden="true"></span>밀도 등고선</label>
    </div>
    <div class="field-stage" aria-busy="true"><p class="field-loading" role="status">지도를 불러오는 중…</p><div class="field-body" hidden>
      <div class="field-focus-layout">
        <div class="field-location">${mapMarkup("delta")}<p class="field-map-note">지도를 눌러 위치 선택 · 등고선은 최대 밀도의 10%</p>
          <div class="field-examples field-map-examples" role="group" aria-label="분산 차이의 예시점"><button type="button" data-example="0" aria-pressed="false">GMM 분산이 작은 점</button><button type="button" data-example="1" aria-pressed="false">GMM 분산이 큰 점</button></div></div>
        <section class="field-inspector" aria-label="선택한 위치의 분산과 속도">
          <div class="field-inspector-head"><h3>선택한 위치</h3><output class="field-coords"></output></div>
          <div class="field-vector-heading"><h4>Component-pair velocity</h4><div class="field-vector-mode" role="group" aria-label="두 prior의 화살표 길이"><button type="button" data-vector-mode="conditional" aria-pressed="true">조건부 속도 <i>b</i></button><button type="button" data-vector-mode="weighted" aria-pressed="false">가중 기여 <i>r·b</i></button></div></div>
          <div class="field-vector-grid">${PRIORS.map(vectorMarkup).join("")}</div>
          <p class="field-vector-note"><span class="field-vector-reading"></span> 굵기·진하기는 posterior <i>r</i>, 검은 화살표는 ∑ <i>r b</i>이다.</p>
          <p class="field-vector-note">상쇄율 = 1 − ‖∑ <i>r b</i>‖ / ∑ <i>r</i>‖<i>b</i>‖. 서로 완전히 상쇄되면 100%, 가중 속도의 크기가 모두 0에 가까우면 —로 표시한다.</p>
          <div class="field-delta-value"><output></output><span>속도 분산 차이</span></div>
          <div class="field-bars" aria-label="두 prior의 속도 분산 분해">
            <div class="field-bar-legend"><span><i class="field-within-key"></i>Pair 내부</span><span><i class="field-between-key"></i>Pair 사이</span></div>
            ${PRIORS.map(barMarkup).join("")}
            <div class="field-bar-axis"><span>0</span><span></span></div>
          </div>
          <div class="field-vector-foot"><button type="button" class="field-next button">이 점의 학습 오차</button></div>
        </section>
      </div>
      <details class="field-more"><summary>추가 지표 / 수치<span class="field-expand" aria-hidden="true">+</span></summary><div class="field-more-inner">
        <div class="field-extra-toolbar"><label class="field-select"><span>지표</span><select>${Object.entries(METRICS).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></label><span class="field-extra-scale"></span></div>
        <div class="field-extra-maps">${PRIORS.map(mapMarkup).join("")}</div><p class="field-metric-note"></p>
        <div class="field-table-wrap field-stat-wrap"><table class="field-stat-table"><caption>선택한 위치의 분산</caption><thead><tr><th scope="col">분산</th><th scope="col">Gaussian</th><th scope="col">GMM</th></tr></thead><tbody>${[["variance", "전체"], ["within", "Pair 내부"], ["between", "Pair 사이"]].map(([key, label]) => `<tr data-stat="${key}"><th scope="row">${label}</th><td></td><td></td></tr>`).join("")}</tbody></table></div>
        <div class="field-pair-grid">${PRIORS.map(tableMarkup).join("")}</div>
        <p class="field-numeric-note">S: source 성분 · T: target 성분 · 전체 분산 = pair 내부 + pair 사이. ΔV 색상은 표시 범위 밖에서 포화됩니다.</p>
      </div></details>
    </div></div>`;
  const find = selector => host.querySelector(selector), select = find("select"), levels = find(".field-toggle input");
  const maps = new Map([...host.querySelectorAll("[data-map]")].map(node => [node.dataset.map, { node, canvas: node.querySelector("canvas") }]));
  let current, hasContent = false, ready = false, vectorMode = "conditional";
  const vectorButtons = [...host.querySelectorAll("[data-vector-mode]")];
  for (const button of vectorButtons) button.addEventListener("click", () => {
    vectorMode = button.dataset.vectorMode;
    controls.invalidate();
  });
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  for (const { canvas } of maps.values()) {
    canvas.addEventListener("click", event => {
      if (!ready) return;
      const point = hitPoint(canvas, event, current.localIndex.axis.length);
      if (point) controls.setPoint(point);
    });
    canvas.addEventListener("keydown", event => {
      if (!ready || !moves[event.key]) return;
      event.preventDefault();
      const [dx, dy] = moves[event.key], clamp = value => Math.max(0, Math.min(current.localIndex.axis.length - 1, value));
      controls.setPoint({ ix: clamp(current.point.ix + dx), iy: clamp(current.point.iy + dy) });
    });
  }
  for (const button of host.querySelectorAll("[data-example]")) button.addEventListener("click", () => {
    const example = current?.localIndex?.examples[Number(button.dataset.example)];
    if (example) controls.setSelection(example.time_index, { ix: example.ix, iy: example.iy });
  });
  for (const button of host.querySelectorAll("[data-opposition]")) button.addEventListener("click", () => {
    const example = current?.localIndex?.opposition_examples?.[button.dataset.opposition];
    if (example) controls.setSelection(example.time_index, { ix: example.ix, iy: example.iy });
  });
  select.addEventListener("change", () => controls.invalidate());
  levels.addEventListener("change", () => controls.invalidate());
  find(".field-next").addEventListener("click", () => controls.openModel());
  find(".field-more").addEventListener("toggle", () => controls.invalidate());

  function render(ctx) {
    current = ctx;
    const { localIndex: index, fieldFrame: frame, point } = ctx;
    ready = Boolean(index && frame && frame.time_index === ctx.timeIndex);
    find(".field-stage").setAttribute("aria-busy", String(!ready)); find(".field-loading").hidden = ready;
    find(".field-body").inert = !ready; find(".field-body").hidden = !ready && !hasContent;
    if (!ready) { find(".field-loading").textContent = ctx.error ? "지도를 불러오지 못했습니다." : "지도를 불러오는 중…"; return; }
    hasContent = true;
    const i = point.iy * index.axis.length + point.ix;
    const contours = levels.checked ? PRIORS.map(prior => ({ values: frame[prior].density, color: COLORS[prior], dashed: prior === "gmm" })) : [];
    const deltaMap = maps.get("delta");
    heatmap(deltaMap.canvas, index.axis, frame.delta, { limit: index.delta_limit, point, diverging: true, contours });
    find('[data-scale="lo"]').textContent = "≤ −" + num(index.delta_limit, 2);
    find('[data-scale="hi"]').textContent = "≥ +" + num(index.delta_limit, 2);
    find(".field-map-note").textContent = levels.checked ? "지도를 눌러 위치 선택 · 실선 Gaussian / 점선 GMM" : "지도를 눌러 위치 선택 · 방향키로 이동";
    for (const button of host.querySelectorAll("[data-example]")) {
      const example = index.examples[Number(button.dataset.example)];
      button.setAttribute("aria-pressed", String(example.time_index === ctx.timeIndex && example.ix === point.ix && example.iy === point.iy));
    }
    find(".field-opposition").hidden = !index.opposition_examples;
    for (const button of host.querySelectorAll("[data-opposition]")) {
      const example = index.opposition_examples?.[button.dataset.opposition];
      button.disabled = !example;
      button.setAttribute("aria-pressed", String(Boolean(example && example.time_index === ctx.timeIndex && example.ix === point.ix && example.iy === point.iy)));
    }
    find(".field-coords").textContent = `(${num(index.axis[point.ix], 3)}, ${num(index.axis[point.iy], 3)}) · t = ${num(ctx.time, 2)}`;
    const delta = frame.delta[i], deltaEl = find(".field-delta-value output");
    deltaEl.textContent = Math.abs(delta) < .0005 ? "차이 < 0.001" : `GMM이 ${num(Math.abs(delta))} ${delta > 0 ? "큼" : "작음"}`;
    deltaEl.dataset.sign = Math.abs(delta) < .0005 ? "zero" : delta > 0 ? "positive" : "negative";
    const details = Object.fromEntries(PRIORS.map(prior => [prior, valuesAt(frame, index, i, prior)]));
    // Both bars use one zero-based scale; each bar is within + between.
    const largestVariance = Math.max(.1, ...PRIORS.map(prior => details[prior].variance));
    const barLimit = Math.ceil(largestVariance * 1.08 * 2) / 2;
    find(".field-bar-axis span:last-child").textContent = num(barLimit, 1);
    const weighted = vectorMode === "weighted";
    for (const button of vectorButtons) button.setAttribute("aria-pressed", String(button.dataset.vectorMode === vectorMode));
    find(".field-vector-reading").textContent = weighted
      ? "색 화살표는 가중 기여 r·b, 범례의 %는 전체 가중 길이 중 각 pair의 비중 r‖b‖ / ∑ r‖b‖이다."
      : "색 화살표는 조건부 평균 속도 b, 범례의 %는 각 pair의 posterior r이다.";
    const arrows = Object.fromEntries(PRIORS.map(prior => [prior, details[prior].pairs.map(pair => weighted
      ? { ...pair, velocity: pair.velocity.map(component => pair.weight * component) }
      : pair)]));
    const velocityLimit = Math.max(...PRIORS.flatMap(prior => [
      ...details[prior].mean.map(Math.abs), ...arrows[prior].flatMap(pair => pair.velocity.map(Math.abs)),
    ]));
    for (const prior of PRIORS) {
      const { pairs, mean, within, between, variance } = details[prior], row = find(`[data-bar="${prior}"]`);
      row.style.setProperty("--within", `${100 * Math.max(0, within) / barLimit}%`);
      row.style.setProperty("--between", `${100 * Math.max(0, between) / barLimit}%`);
      row.querySelector(".field-bar-track").setAttribute("aria-label", `${NAME[prior]} 전체 ${num(variance)}, pair 내부 ${num(within)}, pair 사이 ${num(between)}`);
      row.querySelector(".field-bar-total").textContent = num(variance);
      row.querySelector(".field-split-values").textContent = `내부 ${num(within)} · 사이 ${num(between)}`;
      const figure = find(`[data-vector="${prior}"]`), canvas = figure.querySelector("canvas");
      const legend = figure.querySelector(".field-vector-legend");
      const lengths = pairs.map(pair => pair.weight * Math.hypot(...pair.velocity));
      const totalLength = lengths.reduce((sum, length) => sum + length, 0);
      figure.querySelector("[data-cancellation]").textContent = cancellation(pairs, totalLength);
      legend.setAttribute("aria-label", NAME[prior] + (weighted ? " pair별 가중 속도 길이 비중" : " pair별 posterior"));
      legend.replaceChildren(...pairs.map((pair, k) => {
        const item = document.createElement("li");
        item.style.setProperty("--pair-color", pair.color);
        const share = weighted ? (totalLength < 1e-12 ? "—" : percent(lengths[k] / totalLength)) : percent(pair.weight);
        item.textContent = `${pair.label}  ${share}`;
        return item;
      }));
      canvas.setAttribute("aria-label", `${NAME[prior]} pair별 ${weighted ? "가중 기여" : "조건부 평균 속도"}와 marginal velocity`);
      pairVectors(canvas, arrows[prior], { mean, limit: velocityLimit, color: COLORS[prior] });
      const table = find(`[data-pair="${prior}"]`);
      fillPairRows(table.querySelector("tbody"), pairs);
      table.querySelector("tfoot td").textContent = `(${num(mean[0], 2)}, ${num(mean[1], 2)})`;
    }
    for (const row of host.querySelectorAll("[data-stat]")) PRIORS.forEach((prior, k) => { row.cells[k + 1].textContent = num(details[prior][row.dataset.stat]); });
    if (find(".field-more").open) {
      const metric = select.value, limit = metric === "target_entropy" ? Math.log(2) : Math.max(...frame.gaussian[metric], ...frame.gmm[metric]);
      for (const prior of PRIORS) heatmap(maps.get(prior).canvas, index.axis, frame[prior][metric], {
        limit, point, color: COLORS.gaussian, contours: contours.filter(c => c.values === frame[prior].density), vectors: metric === "density" ? frame[prior].velocity : undefined,
      });
      find(".field-extra-scale").textContent = `공통 범위 0 — ${num(limit, 2)}${metric === "target_entropy" ? " nats" : ""}`;
      find(".field-metric-note").textContent = metric === "target_entropy" ? "Entropy가 클수록 두 target 성분의 posterior가 비슷합니다." : metric === "density" ? "진하기: 밀도 · 화살표: 평균 속도" : "진할수록 분산이 큼 · 두 prior에 같은 색상 범위 적용";
    }
  }
  return { render };
}
