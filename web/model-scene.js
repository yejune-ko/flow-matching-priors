import { OVERLAP_STYLE } from "./theme.js?v=asymmetric-targets-1";
import { createSpatialSurface } from "./spatial-surface.js?v=asymmetric-targets-1";

const PRIORS = { gaussian: "Gaussian", gmm: "GMM" };
const MODEL_NAMES = { cfm: "CFM", oracle: "Oracle" };
const PALETTE = OVERLAP_STYLE;
const INITIAL_CAMERA = Object.freeze({ az: -.72, el: .7 });

function number(value, decimals = 3) {
  if (!Number.isFinite(value)) return "—";
  return value !== 0 && Math.abs(value) < 10 ** -decimals ? value.toExponential(1) : value.toFixed(decimals);
}
function percent(value) { return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—"; }
function textIfChanged(node, value) { if (node.textContent !== value) node.textContent = value; }
function attributeIfChanged(node, name, value) { const text = String(value); if (node.getAttribute(name) !== text) node.setAttribute(name, text); }

function frameMatches(frame, state) {
  if (!frame) return false;
  const times = [frame.t, frame.time].filter(Number.isFinite);
  const hasIndex = Number.isFinite(frame.time_index);
  return (hasIndex || times.length > 0) && (!hasIndex || frame.time_index === state.timeIndex)
    && times.every(time => Math.abs(time - state.time) < 1e-7);
}

// Density determines only the analysis domain. All grid positions inside it have equal weight.
// Errors are the stored per-gridpoint mean squared errors across training seeds.
export function spatialOverlap(density, variance, errors, coverage = .95, topFraction = .2) {
  const n = density.length, support = new Uint8Array(n);
  const byDensity = Array.from({ length: n }, (_, i) => i)
    .filter(i => Number.isFinite(density[i]) && density[i] > 0)
    .sort((a, b) => density[b] - density[a]);
  const total = byDensity.reduce((sum, i) => sum + density[i], 0);
  if (!total || variance.length !== n || errors.length !== n) return null;
  let mass = 0, densityCutoff = 0;
  for (const i of byDensity) {
    mass += density[i]; densityCutoff = density[i];
    if (mass >= coverage * total) break;
  }
  const domain = byDensity.filter(i => density[i] >= densityCutoff);
  for (const i of domain) support[i] = 1;
  function upperMask(values) {
    const sorted = domain.map(i => values[i]).filter(Number.isFinite).sort((a, b) => a - b);
    const mask = new Uint8Array(n);
    if (!sorted.length) return { mask, count: 0, constant: false, threshold: null };
    const h = (1 - topFraction) * (sorted.length - 1), lo = Math.floor(h), hi = Math.ceil(h);
    const threshold = sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo);
    const constant = sorted[0] === sorted.at(-1);
    let count = 0;
    // Strict comparison excludes tied values at the boundary, without arbitrary tie-breaking.
    if (!constant) for (const i of domain) if (Number.isFinite(values[i]) && values[i] > threshold) { mask[i] = 1; count++; }
    return { mask, count, constant, threshold };
  }
  const highV = upperMask(variance), highE = upperMask(errors), categories = new Uint8Array(n), overlapCells = [];
  for (const i of domain) {
    categories[i] = 1 + highV.mask[i] + 2 * highE.mask[i];
    if (categories[i] === 4) overlapCells.push(i);
  }
  const defined = highV.count > 0 && highE.count > 0;
  let note = "";
  if (!highV.count) note = highV.constant ? "분산이 같아 겹침을 정의할 수 없음." : "분산 경계의 동률로 비교할 수 없음.";
  else if (!highE.count) note = highE.constant ? "오차가 같아 겹침을 정의할 수 없음." : "오차 경계의 동률로 비교할 수 없음.";
  return {
    support, highV: highV.mask, highE: highE.mask, categories, overlapCells,
    supportCount: domain.length, varianceCount: highV.count, errorCount: highE.count,
    overlapCount: overlapCells.length, overlap: defined ? overlapCells.length / highV.count : null,
    densityCutoff, varianceThreshold: highV.threshold, errorThreshold: highE.threshold,
    note,
  };
}

export function createModelScene(host, controls) {
  host.innerHTML = `
    <div class="model-workbench">
      <div class="model-toolbar">
        <div class="model-controls">
          <div class="model-chooser"><span>모델</span><div class="model-choice" role="group" aria-label="비교할 학습 모델">
            <button type="button" data-model="cfm" aria-pressed="true">CFM</button><button type="button" data-model="oracle" aria-pressed="false">Oracle</button>
          </div></div>
          <div class="model-chooser"><span>보기</span><div class="model-choice" role="group" aria-label="겹침 지도 보기">
            <button type="button" data-model-view="flat" aria-pressed="true">평면</button><button type="button" data-model-view="surface" aria-pressed="false">입체</button>
          </div></div>
        </div>
        <div class="model-surface-tools" data-ui="surface-tools" hidden><span>높이: 속도 분산</span><button type="button" data-ui="reset-camera">시점 초기화</button></div>
      </div>
      <div class="model-view-notes">
        <div class="model-legend" aria-label="지도 범례">
          <span><i class="high-variance" aria-hidden="true"></i>분산 상위 20%</span><span><i class="high-error" aria-hidden="true"></i>오차 상위 20%</span><span><i class="overlap" aria-hidden="true"></i>겹침</span>
        </div>
        <p class="model-support-note" title="각 prior에서 밀도가 높은 격자점부터 확률질량 95%를 포함한 뒤, 그 안의 위치를 같은 비중으로 비교">격자 내 확률질량 95% · 위치별 동일 비중</p>
      </div>
      <div class="model-overlap-pair" id="model-spatial" data-ui="spatial">
        ${Object.entries(PRIORS).map(([prior, label]) => `
          <figure class="model-overlap-panel" data-model-prior="${prior}">
            <figcaption><h3>${label}</h3><div class="model-overlap-reading"><span>겹침</span><output data-ui="${prior}-overlap">—</output></div></figcaption>
            <div class="model-map-stage" data-ui="${prior}-surface"></div>
            <p class="model-map-note" data-ui="${prior}-note" role="status" hidden></p>
            <output class="model-point-reading" data-ui="${prior}-point" hidden></output>
          </figure>`).join("")}
      </div>
      <div class="model-map-foot"><p>높은 분산 영역 중 오차도 큰 비율</p><output data-ui="coordinates" hidden></output></div>
    </div>`;
  const ui = Object.fromEntries([...host.querySelectorAll("[data-ui]")].map(element => [element.dataset.ui, element]));
  const modelButtons = [...host.querySelectorAll("[data-model]")], viewButtons = [...host.querySelectorAll("[data-model-view]")];
  for (const name of ["variance", "error", "overlap", "support"]) {
    host.style.setProperty(`--model-${name}`, PALETTE[name]);
    host.style.setProperty(`--model-${name}-outline`, PALETTE[`${name}Outline`]);
  }
  host.style.setProperty("--model-hatch", `color-mix(in srgb, ${PALETTE.hatch} ${100 * PALETTE.hatchOpacity}%, transparent)`);
  host.style.setProperty("--model-hatch-spacing", `${PALETTE.hatchSpacing}px`);
  host.style.setProperty("--model-hatch-width", `${PALETTE.hatchWidth}px`);
  let state, receivedState, lastReadyState, model = "cfm", viewMode = "flat", camera = { ...INITIAL_CAMERA }, inspectPoint = false, layoutDirty = true;
  let lastField, lastError, lastModel, lastPointKey, lastErrorMessage, lastTimeIndex, lastPlaying, lastBuffering, lastVisibilityKey;
  let lastSetup, lastIndex, lastModelIndex, lastVarianceLimit;
  let analyses = { gaussian: null, gmm: null };
  const cache = new WeakMap();
  const redraw = () => { if (receivedState) render(receivedState); };
  const views = Object.fromEntries(Object.entries(PRIORS).map(([prior, label]) => [prior,
    createSpatialSurface(ui[`${prior}-surface`], {
      label: `${label}의 분산과 오차 영역`,
      onCamera(nextCamera) { camera = { ...nextCamera }; layoutDirty = true; redraw(); },
      onInvalidate() { layoutDirty = true; redraw(); },
    }),
  ]));
  function syncView() {
    host.dataset.modelView = viewMode;
    for (const button of viewButtons) attributeIfChanged(button, "aria-pressed", button.dataset.modelView === viewMode);
    ui["surface-tools"].hidden = viewMode !== "surface";
  }
  for (const button of modelButtons) button.addEventListener("click", () => { model = button.dataset.model; redraw(); });
  for (const button of viewButtons) button.addEventListener("click", () => {
    viewMode = button.dataset.modelView; layoutDirty = true; syncView(); redraw();
  });
  ui["reset-camera"].addEventListener("click", () => { camera = { ...INITIAL_CAMERA }; layoutDirty = true; redraw(); });
  syncView();
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] };
  for (const prior of Object.keys(PRIORS)) {
    const view = views[prior], canvas = view.canvas;
    canvas.tabIndex = 0; canvas.setAttribute("role", "img");
    canvas.addEventListener("click", event => {
      if (!state?.localIndex || event.defaultPrevented || view.dragging) return;
      const point = view.hitPoint(event);
      if (point) { inspectPoint = true; controls.setPoint(point); redraw(); }
    });
    canvas.addEventListener("keydown", event => {
      if (!state?.localIndex || event.defaultPrevented) return;
      if (view.mode === "surface") {
        if (event.key === "Home") { event.preventDefault(); camera = { ...INITIAL_CAMERA }; }
        else if (directions[event.key]) {
          event.preventDefault(); const [dx, dy] = directions[event.key];
          camera = { az: camera.az + dx * .1, el: Math.max(.16, Math.min(1.45, camera.el + dy * .08)) };
        } else return;
        layoutDirty = true; redraw(); return;
      }
      if (!directions[event.key]) return;
      event.preventDefault(); inspectPoint = true;
      const [dx, dy] = directions[event.key], max = state.localIndex.axis.length - 1, clip = value => Math.max(0, Math.min(max, value));
      controls.setPoint({ ix: clip(state.point.ix + dx), iy: clip(state.point.iy + dy) }); redraw();
    });
  }
  const observer = new ResizeObserver(() => { layoutDirty = true; redraw(); });
  for (const prior of Object.keys(PRIORS)) observer.observe(ui[`${prior}-surface`]);
  // A paused map still needs the latest frame when scrolling brings it into
  // view. Use the main invalidation path so it supplies the current shared state.
  if (typeof IntersectionObserver !== "undefined") {
    const visibilityObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        if (controls.invalidate) controls.invalidate(); else redraw();
      }
    });
    for (const prior of Object.keys(PRIORS)) visibilityObserver.observe(ui[`${prior}-surface`]);
  }
  if (document.fonts?.ready) document.fonts.ready.then(() => { layoutDirty = true; redraw(); });

  function prepare() {
    const { fieldFrame, errorFrame } = state;
    if (!fieldFrame || !errorFrame) return { gaussian: null, gmm: null };
    let perError = cache.get(fieldFrame);
    if (!perError) { perError = new WeakMap(); cache.set(fieldFrame, perError); }
    let perModel = perError.get(errorFrame);
    if (!perModel) { perModel = {}; perError.set(errorFrame, perModel); }
    if (!perModel[model]) {
      perModel[model] = {};
      for (const prior of Object.keys(PRIORS)) {
        const field = fieldFrame[prior], analysis = spatialOverlap(field.density, field.variance, errorFrame.errors[prior][model]);
        perModel[model][prior] = analysis;
      }
    }
    return perModel[model];
  }
  function render(next) {
    receivedState = next;
    if (controls.isVisible && !controls.isVisible("model")) return;
    if (!next?.localIndex || !next.modelIndex || !next.point) return;
    if (lastReadyState && (lastReadyState.setup !== next.setup || lastReadyState.localIndex !== next.localIndex
        || lastReadyState.modelIndex !== next.modelIndex)) lastReadyState = null;
    const count = next.localIndex.axis.length ** 2;
    const ready = frameMatches(next.fieldFrame, next) && frameMatches(next.errorFrame, next)
      && Object.keys(PRIORS).every(prior => next.fieldFrame[prior]?.density?.length === count
        && next.fieldFrame[prior]?.variance?.length === count && next.errorFrame.errors?.[prior]?.[model]?.length === count);
    // Main commits complete time pairs atomically. Keep the last complete pair
    // if a loading/error transition or external caller supplies a partial pair.
    if (ready) { state = next; lastReadyState = { ...next }; }
    else if (lastReadyState && Object.keys(PRIORS).every(prior => lastReadyState.errorFrame.errors?.[prior]?.[model]?.length === count))
      state = { ...lastReadyState, point: next.point, playing: next.playing, error: next.error };
    else state = { ...next, fieldFrame: null, errorFrame: null };
    const playing = Boolean(next.playing), buffering = !ready;
    const varianceLimit = Number.isFinite(state.localIndex.variance_limit) && state.localIndex.variance_limit > 0 ? state.localIndex.variance_limit : 12;
    const changed = lastField !== state.fieldFrame || lastError !== state.errorFrame || lastModel !== model ||
      lastErrorMessage !== state.error || lastTimeIndex !== state.timeIndex || lastSetup !== state.setup
      || lastIndex !== state.localIndex || lastModelIndex !== state.modelIndex || lastVarianceLimit !== varianceLimit;
    const pointKey = inspectPoint ? `${state.point.ix}/${state.point.iy}` : "none";
    const visibleMaps = Object.fromEntries(Object.keys(PRIORS).map(prior => {
      const rect = ui[`${prior}-surface`].getBoundingClientRect();
      return [prior, rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight
        && rect.right > 0 && rect.left < window.innerWidth];
    }));
    const visibilityKey = Object.values(visibleMaps).join("/");
    if (!changed && !layoutDirty && pointKey === lastPointKey && playing === lastPlaying && buffering === lastBuffering && visibilityKey === lastVisibilityKey) return;
    if (model !== lastModel) for (const button of modelButtons) attributeIfChanged(button, "aria-pressed", button.dataset.model === model);
    attributeIfChanged(ui.spatial, "aria-busy", buffering);
    if (playing !== lastPlaying) for (const prior of Object.keys(PRIORS)) attributeIfChanged(ui[`${prior}-overlap`], "aria-live", playing ? "off" : "polite");
    if (changed) {
      analyses = prepare();
      for (const prior of Object.keys(PRIORS)) {
        const data = analyses[prior], output = ui[`${prior}-overlap`], note = ui[`${prior}-note`];
        textIfChanged(output, data ? percent(data.overlap) : "—");
        textIfChanged(note, data?.note || (state.error ? "지도를 불러오지 못했습니다." : !data ? "데이터 불러오는 중…" : ""));
        if (note.hidden !== !note.textContent) note.hidden = !note.textContent;
        attributeIfChanged(output, "data-support-count", data?.supportCount ?? ""); attributeIfChanged(output, "data-variance-count", data?.varianceCount ?? "");
        attributeIfChanged(output, "data-error-count", data?.errorCount ?? ""); attributeIfChanged(output, "data-overlap-count", data?.overlapCount ?? "");
        attributeIfChanged(output, "aria-label", data ? `${PRIORS[prior]}: 높은 분산 ${data.varianceCount}개 위치 중 큰 오차와 겹치는 위치 ${data.overlapCount}개. 겹침 ${percent(data.overlap)}. ${data.note}` : "불러오는 중");
      }
    }
    for (const prior of Object.keys(PRIORS)) {
      const data = analyses[prior];
      const field = state.fieldFrame?.[prior];
      if (visibleMaps[prior]) views[prior].render({
        axis: state.localIndex.axis,
        values: field?.variance ?? null,
        limit: varianceLimit,
        kind: "overlap",
        density: field?.density ?? null,
        errors: state.errorFrame?.errors[prior][model] ?? null,
        analysis: data,
        mode: viewMode,
        playing,
        camera,
        point: inspectPoint ? state.point : null,
        loadingText: state.error ? "데이터를 읽지 못했습니다" : "불러오는 중…",
      });
      const interaction = viewMode === "surface" ? "높이는 속도 분산. 드래그나 방향키로 회전하고 Home으로 시점을 초기화한다. 클릭해 위치를 선택한다." : "클릭하거나 방향키로 위치를 선택한다.";
      attributeIfChanged(views[prior].canvas, "aria-label", `${PRIORS[prior]} · ${MODEL_NAMES[model]} · t=${state.time.toFixed(4)}. 겹침 ${data ? percent(data.overlap) : "—"}. ${interaction}`);
      const pointReadout = ui[`${prior}-point`]; if (pointReadout.hidden !== !inspectPoint) pointReadout.hidden = !inspectPoint;
      if (inspectPoint) {
        const i = state.point.iy * state.localIndex.axis.length + state.point.ix;
        textIfChanged(pointReadout, !data ? "—" : !data.support[i] ? "선택한 점은 비교 영역 밖" :
          `분산 ${number(state.fieldFrame[prior].variance[i])} · 오차 ${number(state.errorFrame.errors[prior][model][i])}`);
      }
    }
    const hideTools = viewMode !== "surface";
    if (ui["surface-tools"].hidden !== hideTools) ui["surface-tools"].hidden = hideTools;
    if (ui.coordinates.hidden !== !inspectPoint) ui.coordinates.hidden = !inspectPoint;
    if (inspectPoint) textIfChanged(ui.coordinates, `x = (${state.localIndex.axis[state.point.ix]}, ${state.localIndex.axis[state.point.iy]})`);
    lastField = state.fieldFrame; lastError = state.errorFrame; lastModel = model; lastPointKey = pointKey;
    lastSetup = state.setup; lastIndex = state.localIndex; lastModelIndex = state.modelIndex; lastVarianceLimit = varianceLimit;
    lastErrorMessage = state.error; lastTimeIndex = state.timeIndex; lastPlaying = playing; lastBuffering = buffering; lastVisibilityKey = visibilityKey; layoutDirty = false;
  }
  function openSpatial() { inspectPoint = true; redraw(); return ui.spatial; }
  return { render, openSpatial };
}
