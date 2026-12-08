import { loadExperiment } from "./data.js";
import { drawField, drawVectors, pickGridPoint, heatColors, pairColors } from "./fields.js";
import { mountSections } from "./sections.js";

const $ = selector => document.querySelector(selector);
const priors = { gaussian: "Gaussian prior", gmm: "GMM prior" };
const metrics = {
  density: ["확률 밀도", "밝은 영역일수록 해당 시점에 표본이 모인다."],
  variance: ["전체 속도 분산", "같은 위치를 지나는 속도가 평균 속도 주위에서 흩어지는 정도이다."],
  between: ["성분 쌍 사이 분산", "출발·도착 성분 쌍의 평균 속도가 서로 다른 정도이다."],
  within: ["성분 쌍 내부 분산", "각 성분 쌍 안의 속도 분산을 사후확률로 가중한 값이다."],
  entropy: ["Target 엔트로피 (nat)", "값이 클수록 어느 도착 성분으로 향할지 불확실하다."],
};
const examples = {
  center: [0.5, 0, 0, "density"], upper: [0.5, 0.75, 0.625, "variance"],
  left: [0.3, -1.25, -0.625, "variance"], inner: [0.3, -0.375, -0.625, "variance"],
};

function format(value, digits = 3) {
  const rounded = Number(value.toFixed(digits));
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(digits);
}
function nearest(values, target) {
  return values.reduce((best, v, i) => Math.abs(v - target) < Math.abs(values[best] - target) ? i : best, 0);
}

async function start() {
  const experiment = await loadExperiment();
  const { axis, times, grid } = experiment;
  const state = { timeIndex: nearest(times, 0.5), ix: nearest(axis, 0), iy: nearest(axis, 0),
                  metric: "density", arrows: true };
  const slider = $("#time");
  slider.max = times.length - 1;
  $("#grid-size").textContent = `${axis.length} × ${axis.length}`;
  $("#time-count").textContent = times.length;
  $("#color-gradient").style.background = `linear-gradient(to right, ${heatColors.join(", ")})`;
  const maps = {}, details = {};
  for (const [prior, name] of Object.entries(priors)) {
    const pairs = grid.pair_order[prior];
    const map = document.createElement("article");
    map.className = `map panel ${prior}`;
    map.innerHTML = `<div class="map-header"><h3><i class="prior-marker"></i>${name}</h3>
      <span class="small-label">출발 성분 ${experiment.config.priors[prior].length}개</span></div>
      <canvas tabindex="0" aria-label="${name} 지도. 클릭 또는 방향키로 위치 선택"></canvas>
      <div class="map-readout"><span>선택점의 <span class="metric-name"></span></span><output></output></div>`;
    $("#map-pair").append(map);
    maps[prior] = { canvas: map.querySelector("canvas"), label: map.querySelector(".metric-name"),
                    value: map.querySelector("output") };
    const detail = document.createElement("article");
    detail.className = `detail panel ${prior}`;
    detail.innerHTML = `<h3><i class="prior-marker"></i>${name}</h3>
      <div class="detail-grid"><canvas role="img" aria-label="${name} 성분별 속도 화살표. 검정은 평균 속도"></canvas>
      <table aria-label="${name} 선택점의 성분별 사후확률과 속도">
      <thead><tr><th scope="col">출발 → 도착</th><th scope="col">확률</th><th scope="col">속도 (x, y)</th></tr></thead>
      <tbody>${pairs.map(([i,j], k) => `<tr><td><i class="swatch" style="background:${pairColors[k]}"></i>${i+1} → ${j+1}</td><td></td><td></td></tr>`).join("")}</tbody></table></div>
      <div class="detail-summary"></div>`;
    $("#pair-detail").append(detail);
    details[prior] = { canvas: detail.querySelector("canvas"), summary: detail.querySelector(".detail-summary"),
                       rows: Array.from(detail.querySelector("tbody").rows) };
  }

  function render() {
    if ($("#explore").hidden) return;
    const t = state.timeIndex, point = state.iy * axis.length + state.ix;
    const [label, description] = metrics[state.metric];
    $("#time-label").value = times[t].toFixed(2);
    slider.value = t;
    slider.setAttribute("aria-valuetext", `t = ${times[t].toFixed(2)}`);
    $("#previous").disabled = t === 0;
    $("#next").disabled = t === times.length - 1;
    $("#metric-title").textContent = label;
    $("#metric-description").textContent = description;
    $("#legend-max").textContent = format(grid.shared_limits[state.metric][1]);
    $("#coordinates").value = `t = ${times[t].toFixed(2)}   (x, y) = (${axis[state.ix]}, ${axis[state.iy]})`;
    $(`input[name=metric][value="${state.metric}"]`).checked = true;
    for (const prior of Object.keys(priors)) {
      const map = maps[prior], detail = details[prior];
      drawField(map.canvas, experiment, prior, t, state.metric, state, state.arrows);
      map.label.textContent = label;
      map.value.value = format(experiment.field(prior, t, state.metric)[point]);
      drawVectors(detail.canvas, experiment, prior, t, state);
      const weights = experiment.field(prior, t, "weights");
      const vectors = experiment.field(prior, t, "pair_velocity");
      const velocity = experiment.field(prior, t, "velocity");
      for (const [i, row] of detail.rows.entries()) {
        const n = point * detail.rows.length + i;
        row.cells[1].textContent = format(weights[n] * 100, 2) + "%";
        row.cells[2].textContent = `(${format(vectors[2*n], 2)}, ${format(vectors[2*n+1], 2)})`;
      }
      detail.summary.innerHTML = `검정 화살표 · <strong>평균 속도 v* = (${format(velocity[2*point])}, ${format(velocity[2*point+1])})</strong>`;
    }
  }
  let playback = null;
  function setPlaying(on) {
    clearInterval(playback);
    playback = null;
    if (on) {
      if (state.timeIndex === times.length - 1) state.timeIndex = 0;
      playback = setInterval(() => {
        state.timeIndex += 1;
        if (state.timeIndex >= times.length - 1) setPlaying(false);
        render();
      }, 420);
    }
    const button = $("#play");
    button.textContent = on ? "Ⅱ" : "▶";
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? "시간 재생 일시정지" : "시간 재생");
    button.title = button.getAttribute("aria-label");
  }
  function setTime(ti) {
    setPlaying(false);
    state.timeIndex = ti;
    render();
  }
  slider.addEventListener("input", () => setTime(Number(slider.value)));
  $("#previous").addEventListener("click", () => setTime(Math.max(0, state.timeIndex - 1)));
  $("#next").addEventListener("click", () => setTime(Math.min(times.length - 1, state.timeIndex + 1)));
  $("#play").addEventListener("click", () => { setPlaying(playback === null); render(); });
  $("#arrows").addEventListener("change", e => { state.arrows = e.target.checked; render(); });
  for (const radio of document.querySelectorAll("input[name=metric]")) {
    radio.addEventListener("change", () => { state.metric = radio.value; render(); });
  }
  for (const {canvas} of Object.values(maps)) {
    canvas.addEventListener("click", e => {
      const point = pickGridPoint(canvas, e, experiment);
      if (point) { Object.assign(state, point); render(); }
    });
    canvas.addEventListener("keydown", e => {
      const delta = {ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowDown: [0,-1], ArrowUp: [0,1]}[e.key];
      if (!delta) return;
      e.preventDefault();
      const clamp = i => Math.max(0, Math.min(axis.length - 1, i));
      state.ix = clamp(state.ix + delta[0]);
      state.iy = clamp(state.iy + delta[1]);
      render();
    });
  }
  function explore(locationState) {
    setPlaying(false);
    Object.assign(state, locationState);
    if (location.hash !== "#explore") location.hash = "explore";
    else render();
  }
  for (const button of document.querySelectorAll("[data-example]")) {
    button.addEventListener("click", () => {
      const [t,x,y,metric] = examples[button.dataset.example];
      explore({timeIndex: nearest(times,t), ix: nearest(axis,x), iy: nearest(axis,y), metric});
    });
  }
  const sections = mountSections(experiment, {setup: $("#setup"), results: $("#results"), onExplore: explore});
  function route() {
    const tab = ["explore","setup","results"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "explore";
    setPlaying(false);
    for (const page of document.querySelectorAll(".page")) page.hidden = page.id !== tab;
    for (const link of document.querySelectorAll("[data-route]")) {
      if (link.dataset.route === tab) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    requestAnimationFrame(() => { if (tab === "explore") render(); if (tab === "setup") sections.refresh(); });
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) setPlaying(false); });
  window.addEventListener("hashchange", route);
  const observer = new ResizeObserver(() => requestAnimationFrame(render));
  for (const map of Object.values(maps)) observer.observe(map.canvas);
  for (const detail of Object.values(details)) observer.observe(detail.canvas);
  $("#load-status").hidden = true;
  route();
}

start().catch(error => {
  const status = $("#load-status");
  status.setAttribute("role", "alert");
  status.textContent = "Colab 데이터를 열 수 없다. " + error.message + " ";
  const retry = document.createElement("button");
  retry.textContent = "다시 불러오기";
  retry.addEventListener("click", () => location.reload());
  status.append(retry);
  for (const page of document.querySelectorAll(".page")) page.hidden = true;
});
