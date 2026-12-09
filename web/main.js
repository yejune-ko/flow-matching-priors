import { drawHero } from "./hero.js?v=smooth-time-1";
import { createPriorView } from "./prior-density.js?v=smooth-time-1";
import { createFieldScene } from "./field-scene.js?v=smooth-time-1";
import { createModelScene } from "./model-scene.js?v=smooth-time-1";
import { createPlaybackData } from "./playback-data.js?v=smooth-time-1";

const byId = id => document.getElementById(id);
const state = {
  timeIndex: 0, time: 0, point: null, setup: null,
  localIndex: null, modelIndex: null, fieldFrame: null, errorFrame: null,
  loading: true, buffering: false, playing: false, error: null,
};
const PLAYBACK_MS = 8000;
let store, playing = false, paintId = 0, playbackId = 0, seekVersion = 0, playVersion = 0;
let clockStart = 0, clockTime = 0, upgradePending = null, requestedIndex = null;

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
  host.innerHTML = `<button class="play-button" type="button" aria-label="${sectionNames[section]} 시간 재생" disabled><svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path class="play-icon" d="M5 3 12.5 8 5 13z" fill="currentColor"/><path class="pause-icon" d="M5 3v10M11 3v10" stroke="currentColor" stroke-width="2.5"/></svg></button>
    <label class="time-label" for="time-${section}">시간</label>
    <output for="time-${section}">—</output>
    <div class="range-wrap"><span aria-hidden="true">0</span><input id="time-${section}" type="range" min="0" max="400" step="1" value="0" aria-label="${sectionNames[section]} 시간" disabled><span aria-hidden="true">1</span></div>
    <div class="time-jumps" aria-label="시간 바로가기"><button type="button" data-time="0" aria-pressed="false" disabled>0</button><button type="button" data-time="0.5" aria-pressed="false" disabled>0.5</button><button type="button" data-time="1" aria-pressed="false" disabled>1</button></div>`;
  host.querySelector("input").addEventListener("input", e => setTime(Number(e.target.value)));
  host.querySelector(".play-button").addEventListener("click", () => playing ? stop() : start());
  host.querySelectorAll("[data-time]").forEach(button => button.addEventListener("click", () => {
    const target = Number(button.dataset.time);
    const i = state.localIndex.times.reduce((best, time, index, times) => Math.abs(time - target) < Math.abs(times[best] - target) ? index : best, 0);
    setTime(i);
  }));
}

function draw() {
  if (!state.setup || !state.localIndex) return;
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
    const input = host.querySelector("input"), button = host.querySelector(".play-button");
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
function commit(index, item) {
  if (!item.fieldFrame || item.fieldFrame.time_index !== index ||
      (item.errorFrame && item.errorFrame.time_index !== index)) throw new Error("시점 데이터가 일치하지 않습니다.");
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
  showError("시점 데이터를 불러오지 못했습니다.", () => error.name === "WorkerError" ? init() : setTime(index));
}

async function setTime(index) {
  if (!state.localIndex) return;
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
  if (!state.localIndex || playing) return;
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
    store.focus(i, { errors, ahead: 28 });
    store.prefetch(i, { errors, ahead: 28 });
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
    store.prefetch(i, { errors, ahead: 28 });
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
    draw(); store.prefetch(i, { errors, ahead: 28 });
  }
  if (i === last) { stop(); return; }
  playbackId = requestAnimationFrame(tick);
}

function setPoint(point) {
  if (!state.localIndex) return;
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
  button.className = "button"; button.type = "button"; button.textContent = "다시 시도"; button.onclick = retry;
  box.hidden = false; box.dataset.error = "true";
  box.replaceChildren(document.createTextNode(message + " "), button);
}

const chapters = ["priors", "field", "model"].map(id => byId(id));
let scrollQueued = false;
function ensureCurrentErrors() {
  if (playing || !state.fieldFrame || !isVisible("model") || state.errorFrame || state.error) return;
  if (requestedIndex !== null && requestedIndex !== state.timeIndex) return;
  const i = state.timeIndex, version = seekVersion;
  if (upgradePending === i) return;
  upgradePending = i;
  store.get(i, { errors: true }).then(item => {
    if (i === state.timeIndex && version === seekVersion && !playing) { commit(i, item); redraw(); }
  }).catch(error => {
    if (i === state.timeIndex && version === seekVersion && !playing && error.name !== "AbortError") fail(error, i);
  }).finally(() => {
    if (upgradePending === i) upgradePending = null;
    if (!playing && !state.error && !state.errorFrame) ensureCurrentErrors();
  });
}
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

async function init() {
  const resume = state.localIndex ? { time: state.time, point: { ...state.point } } : null;
  stop();
  Object.assign(state, { loading: true, error: null, fieldFrame: null, errorFrame: null });
  try {
    store?.dispose(); store = createPlaybackData();
    const [setup, manifest] = await Promise.all([
      fetch("./data/prior_comparison/setup.json?v=smooth-time-1").then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); }),
      store.init(),
    ]);
    Object.assign(state, { setup, localIndex: manifest, modelIndex: manifest });
    const example = manifest.initial_selection;
    const chosen = resume?.point || example;
    state.point = { ix: Math.max(0, Math.min(manifest.axis.length - 1, chosen.ix)), iy: Math.max(0, Math.min(manifest.axis.length - 1, chosen.iy)) };
    const selectedTime = resume ? manifest.times.reduce((best, time, index, times) => Math.abs(time - resume.time) < Math.abs(times[best] - resume.time) ? index : best, 0) : example.time_index;
    for (const host of timeControls) {
      host.querySelector("input").max = manifest.times.length - 1;
      host.querySelectorAll("input,button").forEach(el => { el.disabled = false; });
    }
    drawHero(byId("hero-flow"), setup);
    await setTime(selectedTime); updateReading();
    if (document.fonts?.ready) document.fonts.ready.then(() => { drawHero(byId("hero-flow"), setup); redraw(); });
  } catch { showError("실험 데이터를 불러오지 못했습니다.", init); }
}
init();
