import { drawHero } from "./hero.js?v=compact-analysis-1";
import { createPriorView } from "./prior-density.js?v=compact-analysis-1";
import { createFieldScene } from "./field-scene.js?v=presentation-1";
import { createModelScene } from "./model-scene.js?v=presentation-1";
import { createPlaybackData } from "./playback-data.js?v=compact-analysis-1";
import { PRESENTATION_MOMENTS } from "./presentation-moments.js?v=presentation-1";

const byId = id => document.getElementById(id);
const state = {
  timeIndex: 0, time: 0, point: null, setup: null,
  localIndex: null, modelIndex: null, fieldFrame: null, errorFrame: null,
  loading: true, buffering: false, playing: false, error: null,
  targetId: null, switching: true,
};
const PLAYBACK_MS = 8000;
let store, playing = false, paintId = 0, playbackId = 0, seekVersion = 0, playVersion = 0;
let clockStart = 0, clockTime = 0, upgradePending = null, requestedIndex = null;
let catalog, loadVersion = 0, pendingLoad = null;
let currentModel = "cfm";
const catalogURL = new URL("./data/targets/index.json?v=horizontal-modes-3", document.baseURI);
const targetSelect = byId("target-select");
const playbackAhead = () => store?.recommendedLookahead || 28;

// Resolve the requested chapter once its asynchronously drawn plots are ready.
const entryHash = window.location.hash;
let entryPending = ["#priors", "#field", "#model"].includes(entryHash), entryInteracted = false;
for (const event of ["pointerdown", "wheel", "keydown"]) {
  window.addEventListener(event, () => { entryInteracted = true; }, { once: true, passive: true });
}
function revealEntrySection() {
  if (!entryPending) return;
  entryPending = false;
  requestAnimationFrame(() => {
    if (!entryInteracted && window.location.hash === entryHash) {
      byId(entryHash.slice(1))?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  });
}
function isVisible(name) {
  const element = byId(name);
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight;
}
function needsErrors() {
  return isVisible("model") || (entryPending && entryHash === "#model");
}

const timeControls = [...document.querySelectorAll("[data-time-control]")];
const sectionNames = { priors: "분포", field: "속도 분산", model: "학습 오차" };
for (const host of timeControls) {
  const section = host.dataset.timeControl;
  host.innerHTML = `<button class="play-button" type="button" aria-label="${sectionNames[section]} 시간 재생" disabled><svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path class="play-icon" d="M5 3 12.5 8 5 13z" fill="currentColor"/><path class="pause-icon" d="M5 3v10M11 3v10" stroke="currentColor" stroke-width="2.5"/></svg></button>
    <label class="time-label" for="time-${section}">시간</label>
    <output for="time-${section}">—</output>
    <div class="range-wrap"><span aria-hidden="true">0</span><input id="time-${section}" type="range" min="0" max="400" step="1" value="0" aria-label="${sectionNames[section]} 시간" disabled><span aria-hidden="true">1</span></div>
    <div class="time-shortcuts"><div class="time-jumps" role="group" aria-label="시간 바로가기"><button type="button" data-time="0" aria-pressed="false" disabled>0</button><button type="button" data-time="0.5" aria-pressed="false" disabled>0.5</button></div>
    ${section !== "priors" ? '<button class="time-recommendation" type="button" data-recommended-time data-time="" aria-pressed="false" disabled><span>추천 시점</span><strong data-recommended-value>—</strong></button>' : ""}</div>`;
  host.querySelector("input").addEventListener("input", e => setTime(Number(e.target.value)));
  host.querySelector(".play-button").addEventListener("click", () => playing ? stop() : start());
  host.querySelectorAll("[data-time]").forEach(button => button.addEventListener("click", () => {
    if (!state.localIndex) return;
    const target = Number(button.dataset.time);
    const i = state.localIndex.times.reduce((best, time, index, times) => Math.abs(time - target) < Math.abs(times[best] - target) ? index : best, 0);
    setTime(i);
  }));
}

function syncRecommendation(host) {
  const button = host.querySelector("[data-recommended-time]");
  if (!button) return;
  const section = host.dataset.timeControl;
  const target = state.targetId || catalog?.default || "bimodal";
  const moments = PRESENTATION_MOMENTS[target];
  const time = section === "field" ? moments.field : moments.model[currentModel];
  const key = `${target}:${section}:${currentModel}`;
  if (button.dataset.recommendationKey === key) return;
  button.dataset.recommendationKey = key;
  button.dataset.time = String(time);
  button.querySelector("[data-recommended-value]").textContent = time.toFixed(2);
  const name = section === "field" ? "속도 분산" : currentModel === "cfm" ? "CFM 겹침" : "Oracle 겹침";
  const reason = section === "field"
    ? "서로 다른 방향의 조건부 속도와 높은 분산을 함께 보기 좋은 시점"
    : "두 prior의 분산·오차 겹침을 비교하기 좋은 시점";
  button.title = reason;
  button.setAttribute("aria-label", `${name} 추천 시점 ${time.toFixed(2)}로 이동`);
}

function draw() {
  if (state.switching || !state.setup || !state.localIndex) return;
  ensureCurrentErrors();
  // Time is shared, but invisible plots do not consume a frame's paint budget.
  if (isVisible("priors")) priorView.render(state);
  if (isVisible("field")) panels.field.render(state);
  if (isVisible("model")) panels.model.render(state);
}
function redraw() {
  if (paintId) return;
  paintId = requestAnimationFrame(() => { paintId = 0; draw(); });
}
function syncControls() {
  for (const host of timeControls) {
    syncRecommendation(host);
    const input = host.querySelector("input"), button = host.querySelector(".play-button");
    host.querySelectorAll("input,button").forEach(el => { el.disabled = state.switching || !store || !state.localIndex; });
    const targetIndex = requestedIndex ?? state.timeIndex;
    input.value = targetIndex;
    input.style.setProperty("--progress", `${100 * targetIndex / Math.max(1, Number(input.max))}%`);
    input.setAttribute("aria-valuetext", (state.localIndex?.times[targetIndex] ?? state.time).toFixed(4));
    host.querySelector("output").textContent = state.time.toFixed(4);
    button.classList.toggle("playing", playing);
    button.classList.toggle("is-buffering", state.buffering);
    button.setAttribute("aria-busy", String(state.buffering));
    button.setAttribute("aria-label", `${sectionNames[host.dataset.timeControl]} 시간 ${playing ? "정지" : "재생"}`);
    host.querySelectorAll("[data-time]").forEach(b => b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.time) - state.time) < 1e-8)));
  }
}
function validateFrame(index, item, targetId) {
  if (!item.fieldFrame || item.fieldFrame.time_index !== index ||
      (item.errorFrame && item.errorFrame.time_index !== index)) throw new Error("시점 데이터가 일치하지 않습니다.");
  if (targetId && ((item.fieldFrame.target_id && item.fieldFrame.target_id !== targetId) ||
      (item.errorFrame?.target_id && item.errorFrame.target_id !== targetId))) throw new Error("Target 데이터가 일치하지 않습니다.");
}
function commit(index, item) {
  validateFrame(index, item, state.targetId);
  Object.assign(state, { timeIndex: index, time: state.localIndex.times[index], fieldFrame: item.fieldFrame,
    errorFrame: item.errorFrame, loading: false, buffering: false, error: null });
  byId("app-status").hidden = true;
  if (requestedIndex === index) requestedIndex = null;
  syncControls();
}
function stop() {
  playing = false; state.playing = false; state.buffering = false; playVersion++;
  seekVersion++; requestedIndex = null;
  cancelAnimationFrame(playbackId); playbackId = 0;
  syncControls(); redraw();
  ensureCurrentErrors();
}
function fail(error, index) {
  state.loading = false; state.error = error.message;
  stop(); redraw();
  showError("시점 데이터를 불러오지 못했습니다.", () => error.name === "WorkerError" ? loadTarget(state.targetId, true) : setTime(index));
}

async function setTime(index) {
  if (state.switching || !store || !state.localIndex) return;
  stop();
  const version = ++seekVersion, i = Math.max(0, Math.min(state.localIndex.times.length - 1, Math.round(index)));
  requestedIndex = i;
  const errors = needsErrors(), ready = store.peek(i, errors);
  store.focus(i, { errors, ahead: 4 });
  state.buffering = !ready; syncControls();
  try {
    const item = ready || await store.get(i, { errors });
    if (version !== seekVersion || playing) return;
    if (paintId) { cancelAnimationFrame(paintId); paintId = 0; }
    commit(i, item); draw(); revealEntrySection();
    store.prefetch(i, { errors, ahead: 4 });
  } catch (error) { if (version === seekVersion) fail(error, i); }
}

async function start() {
  if (state.switching || !store || !state.localIndex || playing) return;
  const version = ++playVersion;
  ++seekVersion;
  playing = true; state.playing = true; state.buffering = true; syncControls();
  const requested = requestedIndex ?? state.timeIndex;
  const i = requested === state.localIndex.times.length - 1 ? 0 : requested;
  requestedIndex = i;
  const errors = needsErrors();
  try {
    // A short initial runway and compressed chunk look-ahead prevent each
    // displayed frame from waiting for its own HTTP round trip.
    store.focus(i, { errors, ahead: playbackAhead() });
    store.prefetch(i, { errors, ahead: playbackAhead() });
    const item = await store.get(i, { errors });
    await Promise.all(Array.from({ length: Math.min(5, state.localIndex.times.length - 1 - i) }, (_, k) => store.get(i + k + 1, { errors })));
    if (!playing || version !== playVersion) return;
    resumeClock(i, item, version);
  } catch (error) { if (version === playVersion) fail(error, i); }
}

function resumeClock(index, item, version) {
  if (paintId) { cancelAnimationFrame(paintId); paintId = 0; }
  playbackId = requestAnimationFrame(() => {
    if (!playing || version !== playVersion) return;
    // A buffered frame and its time label become visible in the same paint.
    // Time spent waiting for a delayed paint does not consume the timeline.
    commit(index, item); draw();
    clockTime = state.time; clockStart = performance.now();
    if (index === state.localIndex.times.length - 1) { stop(); return; }
    playbackId = requestAnimationFrame(tick);
  });
}

function tick(now) {
  if (!playing) return;
  const last = state.localIndex.times.length - 1;
  const time = Math.min(1, clockTime + Math.max(0, now - clockStart) / PLAYBACK_MS);
  // Exported times are uniformly spaced. The elapsed clock, not network or
  // drawing duration, determines which genuine evaluated frame is displayed.
  const i = Math.max(state.timeIndex, Math.min(last, Math.floor(time * last + 1e-8)));
  const errors = needsErrors();
  const item = store.peek(i, errors);
  if (!item) {
    const version = playVersion;
    state.buffering = true; syncControls();
    store.prefetch(i, { errors, ahead: playbackAhead() });
    store.get(i, { errors }).then(result => {
      if (!playing || version !== playVersion) return;
      resumeClock(i, result, version);
    }).catch(error => { if (version === playVersion) fail(error, i); });
    return;
  }
  if (i !== state.timeIndex || state.errorFrame !== item.errorFrame) {
    commit(i, item);
    // Paint in this animation callback, without an extra queued frame.
    if (paintId) { cancelAnimationFrame(paintId); paintId = 0; }
    draw(); store.prefetch(i, { errors, ahead: playbackAhead() });
  }
  if (i === last) { stop(); return; }
  playbackId = requestAnimationFrame(tick);
}

function setPoint(point) {
  if (state.switching || !state.localIndex) return;
  const clip = value => Math.max(0, Math.min(state.localIndex.axis.length - 1, Math.round(value)));
  const next = { ix: clip(point.ix), iy: clip(point.iy) };
  if (state.point?.ix === next.ix && state.point?.iy === next.iy) return;
  state.point = next; redraw();
}
function openSection(section) {
  stop();
  history.pushState(null, "", "#" + section);
  byId(section).scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
const controls = {
  setTime, setPoint, isVisible, setSelection(i, p) { setPoint(p); setTime(i); },
  modelChanged(model) { currentModel = model; syncControls(); },
  openModel() { panels.model.openSpatial(); openSection("model-spatial"); }, invalidate: redraw,
};
const panels = {
  field: createFieldScene(byId("scene-field"), controls),
  model: createModelScene(byId("scene-model"), controls),
};
const priorView = createPriorView(byId("priors"), controls);
window.addEventListener("pagehide", stop);
document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });

function showError(message, retry) {
  const box = byId("app-status"), button = document.createElement("button");
  delete box.dataset.loading;
  button.className = "button"; button.type = "button"; button.textContent = "다시 시도"; button.onclick = retry;
  box.hidden = false; box.dataset.error = "true";
  box.replaceChildren(document.createTextNode(message + " "), button);
}

const chapters = ["priors", "field", "model"].map(id => byId(id));
let scrollQueued = false;
function ensureCurrentErrors() {
  if (state.switching || !store || playing || !state.fieldFrame || !isVisible("model") || state.errorFrame || state.error) return;
  if (requestedIndex !== null && requestedIndex !== state.timeIndex) return;
  const i = state.timeIndex, version = seekVersion;
  if (upgradePending?.index === i && upgradePending.store === store) return;
  const task = { index: i, store, version };
  upgradePending = task;
  task.store.get(i, { errors: true }).then(item => {
    if (task.store === store && i === state.timeIndex && version === seekVersion && !playing && !state.switching) { commit(i, item); redraw(); }
  }).catch(error => {
    if (task.store === store && i === state.timeIndex && version === seekVersion && !playing && !state.switching && error.name !== "AbortError") fail(error, i);
  }).finally(() => {
    if (upgradePending === task) upgradePending = null;
    if (!state.switching && !playing && !state.error && !state.errorFrame) ensureCurrentErrors();
  });
}
function updateReading() {
  scrollQueued = false;
  const distance = document.documentElement.scrollHeight - window.innerHeight;
  byId("reading-progress").style.transform = `scaleX(${distance > 0 ? Math.min(1, Math.max(0, window.scrollY / distance)) : 0})`;
  let active = "";
  for (const section of [...chapters, byId("results")]) if (section.getBoundingClientRect().top <= window.innerHeight * .42) active = section.id;
  for (const link of document.querySelectorAll("[data-chapter]")) {
    if (link.dataset.chapter === active) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  redraw();
  // 01/02 can start without downloading any learned-error chunks. Request
  // those only when the third chapter enters the viewport.
  ensureCurrentErrors();
}
window.addEventListener("scroll", () => { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(updateReading); } }, { passive: true });
let sizeTimer;
window.addEventListener("resize", () => {
  cancelAnimationFrame(sizeTimer);
  sizeTimer = requestAnimationFrame(() => { drawHero(byId("hero-flow"), state.setup); redraw(); updateReading(); });
});

async function readJSON(url, signal) {
  const response = await fetch(url, { cache: "no-cache", signal });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

function datasetBusy(busy, label) {
  state.switching = busy;
  document.body.classList.toggle("target-loading", busy);
  for (const section of chapters) {
    section.inert = busy;
    section.setAttribute("aria-busy", String(busy));
  }
  targetSelect.setAttribute("aria-busy", String(busy));
  if (busy) {
    const box = byId("app-status");
    delete box.dataset.error;
    box.dataset.loading = "true";
    box.hidden = false;
    box.textContent = (label || "Target") + " 불러오는 중…";
  }
  syncControls();
}

function validateTarget(setup, manifest, target) {
  if ((manifest.target_id && manifest.target_id !== target.id) ||
      (setup.target_id && setup.target_id !== target.id)) throw new Error("Target 데이터가 일치하지 않습니다.");
  for (const prior of ["gaussian", "gmm"]) {
    const count = setup.priors[prior].weights.length * setup.target.weights.length;
    if (manifest.pair_order[prior].length !== count) throw new Error("성분 연결 데이터가 일치하지 않습니다.");
  }
  if (!Number.isFinite(target.variance_limit) || target.variance_limit <= 0 ||
      !Number.isFinite(catalog.scales.density_max) || catalog.scales.density_max <= 0) {
    throw new Error("공통 그래프 범위가 올바르지 않습니다.");
  }
  if (!["linear", "sqrt"].includes(target.variance_color_scale)) throw new Error("분산 색상 눈금이 올바르지 않습니다.");
  if (manifest.density_max > catalog.scales.density_max + 1e-8 ||
      manifest.variance_max > target.variance_limit + 1e-8) throw new Error("그래프 범위를 벗어나는 데이터입니다.");
}

async function loadTarget(id, force = false) {
  const target = catalog?.targets.find(entry => entry.id === id);
  if (!target || (!force && !state.switching && store && state.targetId === id)) return;
  const token = ++loadVersion;
  const resume = state.localIndex ? { time: state.time, point: { ...state.point } } : null;
  datasetBusy(true, target.label);
  stop();
  upgradePending = null;
  pendingLoad?.controller.abort();
  pendingLoad?.store.dispose();
  store?.dispose();
  store = null;
  state.error = null;
  targetSelect.value = id;
  const nextStore = createPlaybackData(), controller = new AbortController();
  const task = { token, target, store: nextStore, controller };
  pendingLoad = task;
  try {
    const [setup, rawManifest] = await Promise.all([
      readJSON(new URL(target.setup, catalogURL), controller.signal),
      nextStore.init(new URL(target.playback, catalogURL).href),
    ]);
    if (token !== loadVersion) return;
    validateTarget(setup, rawManifest, target);
    // Each target keeps one variance scale for both priors and every time.
    // Density height and spatial axes remain common across all targets.
    const manifest = { ...rawManifest, target_id: id,
      variance_limit: target.variance_limit, variance_color_scale: target.variance_color_scale,
      density_max: catalog.scales.density_max };
    const example = manifest.initial_selection, chosen = resume?.point || example;
    const point = {
      ix: Math.max(0, Math.min(manifest.axis.length - 1, chosen.ix)),
      iy: Math.max(0, Math.min(manifest.axis.length - 1, chosen.iy)),
    };
    const i = resume ? manifest.times.reduce((best, time, index, times) =>
      Math.abs(time - resume.time) < Math.abs(times[best] - resume.time) ? index : best, 0) : example.time_index;
    let errors = needsErrors();
    nextStore.focus(i, { errors, ahead: 4 });
    let item = await nextStore.get(i, { errors });
    if (token !== loadVersion) return;
    // Scrolling into 03 while a target loads must not reveal an old error map.
    if (!item.errorFrame && needsErrors()) {
      errors = true;
      item = await nextStore.get(i, { errors: true });
    }
    if (token !== loadVersion) return;
    validateFrame(i, item, id);
    if (paintId) { cancelAnimationFrame(paintId); paintId = 0; }
    store = nextStore;
    Object.assign(state, { setup, localIndex: manifest, modelIndex: manifest, point, targetId: id });
    for (const host of timeControls) host.querySelector("input").max = manifest.times.length - 1;
    datasetBusy(false);
    commit(i, item);
    drawHero(byId("hero-flow"), setup);
    draw();
    const url = new URL(window.location.href);
    url.searchParams.set("target", id);
    history.replaceState(null, "", url);
    document.body.dataset.target = id;
    nextStore.prefetch(i, { errors, ahead: 4 });
    revealEntrySection();
    updateReading();
  } catch (error) {
    if (token !== loadVersion) return;
    nextStore.dispose();
    if (store === nextStore) store = null;
    controller.abort();
    if (state.targetId && state.targetId !== id) {
      // The old worker was released before switching. Restore that target if
      // the replacement fails, so its visible controls remain usable.
      const recoveryVersion = loadVersion + 1;
      await loadTarget(state.targetId, true);
      if (loadVersion === recoveryVersion && store) {
        showError(target.label + " 데이터를 불러오지 못해 이전 Target을 복원했습니다.", () => loadTarget(id, true));
      }
      return;
    }
    state.error = error.message;
    datasetBusy(false);
    targetSelect.value = state.targetId || id;
    showError(target.label + " 데이터를 불러오지 못했습니다.", () => loadTarget(id, true));
  } finally {
    if (pendingLoad === task) pendingLoad = null;
  }
}

targetSelect.addEventListener("change", () => loadTarget(targetSelect.value));
async function init() {
  try {
    catalog = await readJSON(catalogURL);
    if (catalog.format !== 1 || !Array.isArray(catalog.targets) || catalog.targets.length !== 3 ||
        new Set(catalog.targets.map(entry => entry.id)).size !== 3 ||
        !catalog.targets.some(entry => entry.id === catalog.default)) throw new Error("Target 목록이 올바르지 않습니다.");
    targetSelect.replaceChildren(...catalog.targets.map(entry => {
      const option = document.createElement("option");
      option.value = entry.id; option.textContent = entry.label;
      return option;
    }));
    targetSelect.disabled = false;
    const requested = new URL(window.location.href).searchParams.get("target");
    const initial = catalog.targets.some(entry => entry.id === requested) ? requested : catalog.default;
    await loadTarget(initial);
    if (document.fonts?.ready) document.fonts.ready.then(() => {
      if (state.setup && !state.switching) { drawHero(byId("hero-flow"), state.setup); redraw(); }
    });
  } catch { showError("Target 목록을 불러오지 못했습니다.", init); }
}
init();
