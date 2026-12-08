import { drawHero } from "./hero.js";
import { scatter } from "./plots.js";
import { createFieldScene } from "./field-scene.js";
import { createModelScene } from "./model-scene.js";

const byId = id => document.getElementById(id);
const colors = { gaussian: "#3957ed", gmm: "#ed765e" };
const state = {
  timeIndex: 6, time: .3, point: { ix: 29, iy: 27 }, setup: null,
  localIndex: null, modelIndex: null, fieldFrame: null, errorFrame: null,
  loading: true, error: null,
};
let playing = false, timer, updateTimer, paintId, loadVersion = 0, pending;
const frames = new Map();

// Each experiment has its own reachable controls, with one shared time/selection.
const timeControls = [...document.querySelectorAll("[data-time-control]")];
const sectionNames = { priors: "분포의 변화", field: "속도의 불확실성", model: "학습의 오차" };
for (const host of timeControls) {
  const section = host.dataset.timeControl;
  host.innerHTML = `<button class="play-button" type="button" aria-label="${sectionNames[section]} 시간 재생" disabled><svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path class="play-icon" d="M5 3 12.5 8 5 13z" fill="currentColor"/><path class="pause-icon" d="M5 3v10M11 3v10" stroke="currentColor" stroke-width="2.5"/></svg></button>
    <label class="time-label" for="time-${section}">시간 <i>t</i></label>
    <output for="time-${section}">0.30</output>
    <div class="range-wrap"><span aria-hidden="true">0</span><input id="time-${section}" type="range" min="0" max="20" step="1" value="6" aria-label="${sectionNames[section]} 시간" aria-valuetext="0.30" disabled><span aria-hidden="true">1</span></div>
    <div class="time-jumps" aria-label="시간 바로가기"><button type="button" data-time="0" aria-pressed="false" disabled>0</button><button type="button" data-time="0.5" aria-pressed="false" disabled>.5</button><button type="button" data-time="1" aria-pressed="false" disabled>1</button></div>`;
  host.querySelector("input").addEventListener("input", e => setTime(Number(e.target.value)));
  host.querySelector(".play-button").addEventListener("click", () => {
    if (playing) { stop(); return; }
    playing = true;
    syncControls();
    if (state.timeIndex === state.localIndex.times.length - 1) setTime(0, true);
    else if (!state.loading) scheduleNext();
  });
  host.querySelectorAll("[data-time]").forEach(button => button.addEventListener("click", () => {
    const i = state.localIndex.times.findIndex(t => Math.abs(t - Number(button.dataset.time)) < 1e-8);
    setTime(i);
  }));
}

async function json(path, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!path.endsWith(".gz")) return response.json();
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Some hosts already decompress gzip responses; accept both representations.
  if (bytes[0] !== 31 || bytes[1] !== 139) return JSON.parse(new TextDecoder().decode(bytes));
  if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 압축 데이터 읽기를 지원하지 않습니다.");
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}

async function frame(path, signal) {
  if (frames.has(path)) return frames.get(path);
  const data = await json(path, signal);
  if (frames.size >= 12) frames.delete(frames.keys().next().value);
  frames.set(path, data);
  return data;
}

function redraw() {
  cancelAnimationFrame(paintId);
  paintId = requestAnimationFrame(() => {
    if (!state.setup) return;
    for (const prior of Object.keys(colors)) {
      const density = byId("contours").checked ? state.fieldFrame?.[prior].density : null;
      scatter(byId("scatter-" + prior), state.localIndex.axis, state.setup.samples[prior], state.time, colors[prior], { density });
    }
    panels.field.render(state);
    panels.model.render(state);
  });
}

function syncControls() {
  for (const host of timeControls) {
    const input = host.querySelector("input"), button = host.querySelector(".play-button");
    input.value = state.timeIndex;
    input.style.setProperty("--progress", `${100 * state.timeIndex / Number(input.max)}%`);
    input.setAttribute("aria-valuetext", state.time.toFixed(2));
    host.querySelector("output").textContent = state.time.toFixed(2);
    button.classList.toggle("playing", playing);
    button.setAttribute("aria-label", `${sectionNames[host.dataset.timeControl]} 시간 ${playing ? "정지" : "재생"}`);
    host.querySelectorAll("[data-time]").forEach(b => b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.time) - state.time) < 1e-8)));
  }
}
function stop() { clearTimeout(timer); playing = false; syncControls(); }
function scheduleNext() {
  clearTimeout(timer);
  if (!playing) return;
  if (state.timeIndex === state.localIndex.times.length - 1) { stop(); return; }
  timer = setTimeout(() => setTime(state.timeIndex + 1, true), 650);
}

function reloadFrames(delay = 0) {
  if (!state.localIndex) return;
  const version = ++loadVersion;
  pending?.abort(); clearTimeout(updateTimer); clearTimeout(timer);
  pending = new AbortController();
  const signal = pending.signal, i = state.timeIndex, time = state.time;
  const analytic = "./data/local_variance/" + state.localIndex.frames[i];
  const errorMap = "./data/learned_errors/" + state.modelIndex.frames[i];
  state.fieldFrame = frames.get(analytic) ?? null;
  state.errorFrame = frames.get(errorMap) ?? null;
  state.loading = !state.fieldFrame || !state.errorFrame;
  state.error = null;
  byId("app-status").hidden = true;
  redraw();
  updateTimer = setTimeout(async () => {
    try {
      const [field, model] = await Promise.all([frame(analytic, signal), frame(errorMap, signal)]);
      if (version !== loadVersion) return;
      if (field.time_index !== i || Math.abs(model.time - time) > 1e-8) throw new Error("시점 데이터가 일치하지 않습니다.");
      state.fieldFrame = field; state.errorFrame = model; state.loading = false;
      redraw(); scheduleNext();
    } catch (error) {
      if (signal.aborted || version !== loadVersion) return;
      state.loading = false; state.error = error.message;
      stop(); redraw();
      showError("시점 데이터를 불러오지 못했습니다.", () => reloadFrames());
    }
  }, delay);
}

function setTime(index, autoplay = false) {
  if (!state.localIndex) return;
  if (!autoplay) stop();
  state.timeIndex = Math.max(0, Math.min(state.localIndex.times.length - 1, Math.round(index)));
  state.time = state.localIndex.times[state.timeIndex];
  syncControls();
  reloadFrames(autoplay ? 0 : 55);
}
function setPoint(point) {
  if (!state.localIndex) return;
  const clip = value => Math.max(0, Math.min(state.localIndex.axis.length - 1, Math.round(value)));
  state.point = { ix: clip(point.ix), iy: clip(point.iy) };
  redraw();
}
function openSection(section) {
  stop();
  history.pushState(null, "", "#" + section);
  byId(section).scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
const controls = {
  setTime, setPoint, setSelection(i, p) { setPoint(p); setTime(i); },
  openModel() { openSection("model"); }, invalidate: redraw,
};
const panels = {
  field: createFieldScene(byId("scene-field"), controls),
  model: createModelScene(byId("scene-model"), controls),
};
byId("contours").addEventListener("change", redraw);
window.addEventListener("pagehide", stop);
document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });

function fillList(host, rows, className) {
  const dl = document.createElement("dl");
  dl.className = className;
  for (const [key, value] of rows) {
    const row = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = key; dd.textContent = value; row.append(dt, dd); dl.append(row);
  }
  host.replaceChildren(...(host.tagName === "DL" ? dl.children : [dl]));
}
function showSettings() {
  const { setup, modelIndex: model } = state;
  const coordinates = values => values.map(v => "(" + v.join(", ") + ")").join(" · ");
  const covariances = values => values.map(v => "[" + v.map(row => "[" + row.join(", ") + "]").join(", ") + "]").join(" · ");
  fillList(byId("settings-data"), [
    ["Gaussian prior", "μ = " + coordinates(setup.priors.gaussian.means) + " · Σ = I"],
    ["GMM prior", "중심 " + coordinates(setup.priors.gmm.means) + " · 각 성분 Σ = diag(0.36, 1) · 가중치 " + setup.priors.gmm.weights.join(", ")],
    ["Target GMM", "중심 " + coordinates(setup.target.means) + " · 성분별 Σ = " + covariances(setup.target.covariances) + " · 가중치 " + setup.target.weights.join(", ")],
  ], "setup-list");
  const note = document.createElement("p"); note.className = "setup-footnote";
  note.textContent = `prior별 endpoint ${setup.pairs_per_prior.toLocaleString()}쌍 · seed ${setup.seed} · X₀와 X₁은 독립. 평균·공분산의 일치는 분포 파라미터를 기준으로 한다.`;
  byId("settings-data").append(note);
  fillList(byId("training-settings"), [
    ["Network", "3 → 128 → 128 → 128 → 2 · SiLU"],
    ["Training", `${model.epochs} epochs · batch ${model.batch_size} · Adam`],
    ["Train / held-out", `${model.train_size.toLocaleString()} / ${model.holdout_size.toLocaleString()} endpoint pairs`],
    ["Seeds", model.seeds.join(" · ")],
    ["Comparison", "동일 구조 · 초기 가중치 · minibatch 순서"],
    ["Evaluation", `${state.localIndex.times.length}개 시점 · exact velocity에 대한 제곱 오차`],
  ], "method-grid");
  for (const [id, t] of [["finding-overlap-high", .5], ["finding-overlap-low", .8]]) {
    const i = model.times.findIndex(value => Math.abs(value - t) < 1e-8);
    byId(id).textContent = (model.metrics.gmm.cfm[i].top20_overlap * 100).toFixed(1) + "%";
  }
}

for (const link of document.querySelectorAll("[data-observation]")) link.addEventListener("click", event => {
  if (!state.setup) return;
  event.preventDefault();
  if (link.dataset.observation === "sign") {
    byId("scene-field").querySelector('[data-example="1"]').click();
    openSection("field");
  } else {
    byId("scene-model").querySelector('[data-prior="gmm"]').click();
    const metric = byId("scene-model").querySelector('[data-ui="metric"]');
    metric.value = "overlap"; metric.dispatchEvent(new Event("change"));
    setTime(state.localIndex.times.findIndex(t => Math.abs(t - .5) < 1e-8));
    openSection("model");
  }
});
function showError(message, retry) {
  const box = byId("app-status"), button = document.createElement("button");
  button.className = "button"; button.type = "button"; button.textContent = "다시 시도"; button.onclick = retry;
  box.hidden = false; box.dataset.error = "true";
  box.replaceChildren(document.createTextNode(message + " "), button);
}

const chapters = ["priors", "field", "model"].map(id => byId(id));
let scrollQueued = false;
function updateReading() {
  scrollQueued = false;
  const distance = document.documentElement.scrollHeight - window.innerHeight;
  byId("reading-progress").style.transform = `scaleX(${distance > 0 ? Math.min(1, Math.max(0, window.scrollY / distance)) : 0})`;
  let active = "";
  for (const section of chapters) if (section.getBoundingClientRect().top <= window.innerHeight * .42) active = section.id;
  for (const link of document.querySelectorAll("[data-chapter]")) {
    if (link.dataset.chapter === active) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}
window.addEventListener("scroll", () => { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(updateReading); } }, { passive: true });
let sizeTimer;
window.addEventListener("resize", () => {
  cancelAnimationFrame(sizeTimer);
  sizeTimer = requestAnimationFrame(() => { drawHero(byId("hero-flow"), state.setup); redraw(); updateReading(); });
});

async function init() {
  try {
    const [setup, localIndex, modelIndex] = await Promise.all([
      json("./data/prior_comparison/setup.json"), json("./data/local_variance/index.json"), json("./data/learned_errors/index.json"),
    ]);
    if (["axis", "times"].some(key => JSON.stringify(localIndex[key]) !== JSON.stringify(modelIndex[key]))) throw new Error("격자가 일치하지 않습니다.");
    Object.assign(state, { setup, localIndex, modelIndex });
    state.point = { ix: localIndex.examples[1].ix, iy: localIndex.examples[1].iy };
    for (const host of timeControls) {
      host.querySelector("input").max = localIndex.times.length - 1;
      host.querySelectorAll("input,button").forEach(el => { el.disabled = false; });
    }
    showSettings(); drawHero(byId("hero-flow"), setup); setTime(state.timeIndex); updateReading();
    if (document.fonts?.ready) document.fonts.ready.then(() => { drawHero(byId("hero-flow"), setup); redraw(); });
  } catch { showError("실험 데이터를 불러오지 못했습니다.", init); }
}
init();
