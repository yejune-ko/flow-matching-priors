import { heatmap, hitPoint, pairVectors } from "./plots.js";

const PRIORS = ["gaussian", "gmm"];
const NAME = { gaussian: "Gaussian", gmm: "GMM" };
const COLOR = { gaussian: "#137d77", gmm: "#c46742" };
const sequential = "#285c5a";
const metrics = {
  delta: "Variance 차이 · ΔV",
  variance: "Total variance",
  between: "Between-pair variance",
  within: "Within-pair variance",
  target_entropy: "Target posterior entropy",
  density: "Density · marginal velocity",
};

function num(value, digits = 3) {
  return (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value)
    .toFixed(digits).replace(/^-/, "−");
}

function signed(value) {
  return (value > 0.0005 ? "+" : "") + num(value);
}

function percent(value) {
  if (value === 0) return "0%";
  if (value < 0.001) return "<0.1%";
  if (value > 0.999 && value < 1) return ">99.9%";
  return (value * 100).toFixed(1) + "%";
}

function pairMarkup(prior) {
  return `<section class="field-pair" data-pair="${prior}">
    <h4><i class="field-dot ${prior}"></i>${NAME[prior]}</h4>
    <div class="field-pair-content">
      <canvas class="field-vector" role="img" aria-label="${NAME[prior]} component pair별 평균 velocity와 marginal velocity"></canvas>
      <table><thead><tr><th scope="col">S → T</th><th scope="col">Posterior</th><th scope="col">Velocity (x, y)</th></tr></thead><tbody></tbody>
        <tfoot><tr><th scope="row" colspan="2">Marginal v*</th><td></td></tr></tfoot></table>
    </div></section>`;
}

function mapMarkup(key) {
  const title = key === "delta" ? "Variance 차이" : NAME[key] + " prior";
  return `<figure class="field-map" data-map="${key}">
    <figcaption>${key === "delta" ? "" : `<i class="field-dot ${key}"></i>`}${title}</figcaption>
    <canvas tabindex="0" role="group" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" aria-label="${title} 지도. 클릭하거나 방향키로 격자점을 선택한다."></canvas>
  </figure>`;
}

function valuesAt(frame, index, pointIndex, prior) {
  const values = frame[prior];
  const order = index.pair_order[prior];
  const pairs = order.map(([source, target], k) => {
    const i = pointIndex * order.length + k;
    return {
      label: `S${source + 1} → T${target + 1}`,
      velocity: [values.pair_velocity[2 * i], values.pair_velocity[2 * i + 1]],
      weight: values.weights[i],
      color: COLOR[prior],
    };
  });
  return {
    pairs,
    mean: [values.velocity[2 * pointIndex], values.velocity[2 * pointIndex + 1]],
    variance: values.variance[pointIndex],
    within: values.within[pointIndex],
    between: values.between[pointIndex],
  };
}

function fillPairRows(body, pairs) {
  body.replaceChildren(...pairs.map(pair => {
    const row = document.createElement("tr");
    const title = document.createElement("th");
    title.scope = "row";
    title.textContent = pair.label;
    row.append(title);
    row.insertCell().textContent = percent(pair.weight);
    row.insertCell().textContent = `(${num(pair.velocity[0], 2)}, ${num(pair.velocity[1], 2)})`;
    return row;
  }));
}

export function createFieldScene(host, controls) {
  host.innerHTML = `<div class="field-tools">
      <label class="field-select"><span>지표</span><select>
        ${Object.entries(metrics).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}
      </select></label>
      <label class="field-toggle switch-label"><input type="checkbox" checked><span class="switch" aria-hidden="true"></span>밀도 등고선</label>
      <div class="field-examples" role="group" aria-label="분산 차이의 예시점">
        <span>예시점</span>
        <button type="button" data-example="0" aria-pressed="false">ΔV &lt; 0</button>
        <button type="button" data-example="1" aria-pressed="false">ΔV &gt; 0</button>
      </div>
    </div>
    <p class="field-loading" role="status">데이터를 불러오는 중…</p>
    <div class="field-body" hidden>
      <div class="field-layout">
        <section class="plot-panel field-map-panel" aria-label="위치별 field">
          <div class="field-maps">
            ${mapMarkup("delta")}${PRIORS.map(mapMarkup).join("")}
          </div>
          <div class="field-map-foot">
            <div class="field-scale"><span data-scale="lo"></span><i></i><span data-scale="hi"></span></div>
            <div class="field-map-key">
              <span class="field-key-delta">ΔV = V<sub>GMM</sub> − V<sub>Gaussian</sub></span>
              <span class="field-key-level">밀도 10% 등고선</span>
            </div>
          </div>
        </section>
        <aside class="plot-panel field-inspector" aria-label="선택점의 분산">
          <div class="field-inspector-head"><h3>선택점</h3><output class="field-coords"></output></div>
          <div class="field-delta-value"><span>Variance 차이 ΔV</span><output></output></div>
          <table class="field-stat-table"><thead><tr><th scope="col">Variance</th>
            <th scope="col"><i class="field-dot gaussian"></i>Gaussian</th>
            <th scope="col"><i class="field-dot gmm"></i>GMM</th></tr></thead>
            <tbody>${[["variance", "Total"], ["within", "Within-pair"], ["between", "Between-pair"]].map(([key, label]) =>
              `<tr data-stat="${key}"><th scope="row">${label}</th><td></td><td></td></tr>`).join("")}</tbody>
          </table>
          <button type="button" class="field-next">이 점의 학습 오차</button>
        </aside>
      </div>
      <section class="plot-panel field-pairs" aria-label="선택점의 component pair">
        <div class="field-pair-heading"><h3>Component pair</h3>
          <span>색 화살표는 pair velocity, 검은 화살표는 marginal velocity</span></div>
        <div class="field-pair-grid">${PRIORS.map(pairMarkup).join("")}</div>
        <p class="field-pair-note">S는 source, T는 target 성분이다. 화살표 진하기는 posterior를 나타낸다.</p>
      </section>
    </div>`;

  const find = selector => host.querySelector(selector);
  const select = find("select");
  const levels = find(".field-toggle input");
  const maps = new Map([...host.querySelectorAll("[data-map]")].map(node =>
    [node.dataset.map, { node, canvas: node.querySelector("canvas") }]));
  let current;

  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  for (const { canvas } of maps.values()) {
    canvas.addEventListener("click", event => {
      if (!current?.fieldFrame) return;
      const point = hitPoint(canvas, event, current.localIndex.axis.length);
      if (point) controls.setPoint(point);
    });
    canvas.addEventListener("keydown", event => {
      if (!current?.fieldFrame || !moves[event.key]) return;
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      const clamp = value => Math.max(0, Math.min(current.localIndex.axis.length - 1, value));
      controls.setPoint({ ix: clamp(current.point.ix + dx), iy: clamp(current.point.iy + dy) });
    });
  }
  for (const button of host.querySelectorAll("[data-example]")) {
    button.addEventListener("click", () => {
      const example = current?.localIndex?.examples[Number(button.dataset.example)];
      if (example) {
        select.value = "delta";
        controls.setSelection(example.time_index, { ix: example.ix, iy: example.iy });
      }
    });
  }
  select.addEventListener("change", () => controls.invalidate());
  levels.addEventListener("change", () => controls.invalidate());
  find(".field-next").addEventListener("click", () => controls.openModel());

  function render(ctx) {
    current = ctx;
    const { localIndex: index, fieldFrame: frame, point } = ctx;
    const ready = Boolean(index && frame && frame.time_index === ctx.timeIndex);
    find(".field-loading").hidden = ready;
    find(".field-body").hidden = !ready;
    if (!ready) {
      find(".field-loading").textContent = ctx.error ? "이 시점의 field를 불러올 수 없습니다." : "데이터를 불러오는 중…";
      return;
    }
    const metric = select.value;
    const diverging = metric === "delta";
    const i = point.iy * index.axis.length + point.ix;
    const limit = diverging ? index.delta_limit : metric === "target_entropy" ? Math.log(2) :
      Math.max(...frame.gaussian[metric], ...frame.gmm[metric]);
    const contours = levels.checked ? PRIORS.map(prior =>
      ({ values: frame[prior].density, color: COLOR[prior], dashed: prior === "gmm" })) : [];
    find(".field-maps").classList.toggle("is-paired", !diverging);
    for (const [key, { node, canvas }] of maps) {
      node.hidden = (key === "delta") !== diverging;
      if (node.hidden) continue;
      heatmap(canvas, index.axis, diverging ? frame.delta : frame[key][metric], {
        limit, point, diverging, color: sequential,
        contours: diverging ? contours : contours.filter(c => c.values === frame[key].density),
        vectors: metric === "density" ? frame[key].velocity : undefined,
      });
    }
    find(".field-scale").classList.toggle("is-signed", diverging);
    find('[data-scale="lo"]').textContent = diverging ? "≤ −" + num(limit, 2) : "0";
    find('[data-scale="hi"]').textContent = (diverging ? "≥ +" : "") + num(limit, 2)
      + (metric === "target_entropy" ? " nats" : "");
    find(".field-key-delta").hidden = !diverging;
    find(".field-key-level").hidden = !levels.checked;
    find(".field-key-level").textContent = diverging ? "밀도 10% 등고선 · 실선 Gaussian / 점선 GMM" : "각 prior 최대 밀도의 10% 등고선";
    for (const button of host.querySelectorAll("[data-example]")) {
      const e = index.examples[Number(button.dataset.example)];
      button.setAttribute("aria-pressed", String(e.time_index === ctx.timeIndex && e.ix === point.ix && e.iy === point.iy));
    }
    find(".field-coords").textContent = `(${num(index.axis[point.ix])}, ${num(index.axis[point.iy])})`;
    const deltaEl = find(".field-delta-value output");
    deltaEl.textContent = signed(frame.delta[i]);
    deltaEl.dataset.sign = Math.abs(frame.delta[i]) < 0.0005 ? "zero" : (frame.delta[i] > 0 ? "positive" : "negative");
    const details = Object.fromEntries(PRIORS.map(prior => [prior, valuesAt(frame, index, i, prior)]));
    for (const row of host.querySelectorAll("[data-stat]")) {
      PRIORS.forEach((prior, k) => { row.cells[k + 1].textContent = num(details[prior][row.dataset.stat]); });
    }
    // 같은 선택점의 두 vector diagram이 방향과 길이를 직접 비교할 수 있도록 축을 공유한다.
    const velocityLimit = Math.max(0.1, ...PRIORS.flatMap(prior =>
      details[prior].pairs.flatMap(pair => pair.velocity.map(Math.abs))));
    for (const prior of PRIORS) {
      const panel = find(`[data-pair="${prior}"]`);
      const { pairs, mean } = details[prior];
      pairVectors(panel.querySelector("canvas"), pairs.map(({ velocity, weight, color }) => ({ velocity, weight, color })), {
        mean, limit: velocityLimit, color: COLOR[prior],
      });
      fillPairRows(panel.querySelector("tbody"), pairs);
      panel.querySelector("tfoot td").textContent = `(${num(mean[0], 2)}, ${num(mean[1], 2)})`;
    }
  }
  return { render };
}
