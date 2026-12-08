import { COLORS } from "./theme.js?v=spatial-overlap-1";

const PRIORS = { gaussian: "Gaussian", gmm: "GMM" };
const MODEL_NAMES = { cfm: "CFM", oracle: "Oracle" };
const PALETTE = {
  variance: COLORS.highVariance ?? "#6d28d9",
  error: COLORS.highError ?? "#d97706",
  overlap: COLORS.overlap ?? "#18232d",
  support: COLORS.support ?? "#e8ebf0",
  paper: COLORS.paper,
};
const MONO = 'ui-monospace, "SFMono-Regular", Consolas, monospace';

function number(value, decimals = 3) {
  if (!Number.isFinite(value)) return "—";
  return value !== 0 && Math.abs(value) < 10 ** -decimals ? value.toExponential(1) : value.toFixed(decimals);
}
function percent(value) { return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—"; }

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

function hexRgb(color) { return [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16)); }
function raster(analysis, n) {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = n;
  const ctx = canvas.getContext("2d"), pixels = ctx.createImageData(n, n);
  const colors = [PALETTE.paper, PALETTE.support, PALETTE.variance, PALETTE.error, PALETTE.overlap].map(hexRgb);
  for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
    const i = iy * n + ix, offset = 4 * ((n - 1 - iy) * n + ix), color = colors[analysis.categories[i]];
    pixels.data[offset] = color[0]; pixels.data[offset + 1] = color[1]; pixels.data[offset + 2] = color[2]; pixels.data[offset + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0); return canvas;
}
function boundary(mask, n) {
  const segments = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    if (!mask[i]) continue;
    if (x === 0 || !mask[i - 1]) segments.push([x - .5, y - .5, x - .5, y + .5]);
    if (x === n - 1 || !mask[i + 1]) segments.push([x + .5, y - .5, x + .5, y + .5]);
    if (y === 0 || !mask[i - n]) segments.push([x - .5, y - .5, x + .5, y - .5]);
    if (y === n - 1 || !mask[i + n]) segments.push([x - .5, y + .5, x + .5, y + .5]);
  }
  return segments;
}
function planeBounds(width, height) {
  const leftGutter = 38, rightGutter = 22, topGutter = 18, bottomGutter = 32;
  const side = Math.max(1, Math.min(width - leftGutter - rightGutter, height - topGutter - bottomGutter));
  const left = leftGutter + (width - leftGutter - rightGutter - side) / 2;
  const top = topGutter + (height - topGutter - bottomGutter - side) / 2;
  return { left, top, side, right: left + side, bottom: top + side };
}
function drawMap(canvas, axis, analysis, point, loadingText) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 10 || height < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const pixelsW = Math.round(width * dpr), pixelsH = Math.round(height * dpr);
  if (canvas.width !== pixelsW) canvas.width = pixelsW;
  if (canvas.height !== pixelsH) canvas.height = pixelsH;
  const ctx = canvas.getContext("2d"); ctx.setTransform(pixelsW / width, 0, 0, pixelsH / height, 0, 0); ctx.clearRect(0, 0, width, height);
  const p = planeBounds(width, height), n = axis.length, step = p.side / (n - 1);
  const gx = value => p.left + value * step, gy = value => p.bottom - value * step;
  ctx.save(); ctx.beginPath(); ctx.rect(p.left, p.top, p.side, p.side); ctx.clip();
  ctx.fillStyle = PALETTE.paper; ctx.fillRect(p.left, p.top, p.side, p.side);
  if (analysis) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(analysis.raster, .5, .5, n - 1, n - 1, p.left, p.top, p.side, p.side);
    if (analysis.overlapCells.length) {
      ctx.save(); ctx.beginPath();
      for (const i of analysis.overlapCells) { const x = i % n, y = Math.floor(i / n); ctx.rect(gx(x - .5), gy(y + .5), step, step); }
      ctx.clip(); ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = .8;
      ctx.beginPath();
      for (let d = -p.side; d < p.side * 2; d += 7) { ctx.moveTo(p.left + d, p.bottom); ctx.lineTo(p.left + d + p.side, p.top); }
      ctx.stroke(); ctx.restore();
    }
    function strokeBoundary(segments, color, width, dashed = false) {
      ctx.beginPath(); for (const [x0, y0, x1, y1] of segments) { ctx.moveTo(gx(x0), gy(y0)); ctx.lineTo(gx(x1), gy(y1)); }
      ctx.setLineDash(dashed ? [3, 2] : []); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); ctx.setLineDash([]);
    }
    strokeBoundary(analysis.supportBoundary, "#9ba6b2", .85);
    strokeBoundary(analysis.varianceBoundary, PALETTE.variance, 1.2);
    strokeBoundary(analysis.errorBoundary, PALETTE.error, 1.2, true);
  } else {
    ctx.fillStyle = COLORS.muted; ctx.font = `14px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(loadingText, p.left + p.side / 2, p.top + p.side / 2);
  }
  if (point) {
    const x = gx(point.ix), y = gy(point.iy);
    ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = COLORS.ink; ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1; ctx.strokeRect(p.left, p.top, p.side, p.side);
  ctx.fillStyle = COLORS.muted; ctx.font = `12px ${MONO}`; ctx.textBaseline = "middle";
  const min = axis[0], max = axis.at(-1);
  for (let k = 0; k <= 4; k++) {
    const value = min + (max - min) * k / 4, offset = p.side * k / 4;
    ctx.textAlign = "center"; ctx.fillText(Number(value.toFixed(2)).toString(), p.left + offset, p.bottom + 15);
    ctx.textAlign = "right"; ctx.fillText(Number(value.toFixed(2)).toString(), p.left - 8, p.bottom - offset);
  }
  ctx.font = "italic 13px Georgia, serif"; ctx.textAlign = "left";
  ctx.fillText("x₁", p.right + 6, p.bottom + 1); ctx.fillText("x₂", p.left + 3, p.top - 9);
}
function hitPoint(canvas, event, n) {
  const rect = canvas.getBoundingClientRect(), p = planeBounds(rect.width, rect.height);
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  if (x < p.left || x > p.right || y < p.top || y > p.bottom) return null;
  return { ix: Math.round((x - p.left) / p.side * (n - 1)), iy: Math.round((p.bottom - y) / p.side * (n - 1)) };
}

export function createModelScene(host, controls) {
  host.innerHTML = `
    <div class="model-workbench">
      <div class="model-toolbar">
        <div class="model-chooser"><span>모델</span><div class="model-choice" role="group" aria-label="비교할 학습 모델">
          <button type="button" data-model="cfm" aria-pressed="true">CFM</button><button type="button" data-model="oracle" aria-pressed="false">Oracle</button>
        </div></div>
        <div class="model-legend" aria-label="지도 범례">
          <span><i class="high-variance"></i>분산 상위 20%</span><span><i class="high-error"></i>오차 상위 20%</span><span><i class="overlap"></i>겹침</span>
        </div>
      </div>
      <p class="model-support-note" title="각 prior의 격자 밀도 합 95%를 포함하는 영역">표시 범위의 확률질량 95% · 위치별 동일 비중</p>
      <div class="model-overlap-pair" id="model-spatial" data-ui="spatial">
        ${Object.entries(PRIORS).map(([prior, label]) => `
          <figure class="model-overlap-panel">
            <figcaption><h3>${label}</h3></figcaption>
            <canvas class="model-overlap-map" data-ui="${prior}-map" tabindex="0" role="img" aria-label="${label}의 높은 분산과 큰 오차가 겹치는 영역. 클릭하거나 방향키로 위치를 선택한다."></canvas>
            <div class="model-overlap-reading"><span>겹침</span><output data-ui="${prior}-overlap">—</output></div>
            <p class="model-map-note" data-ui="${prior}-note" role="status" hidden></p>
            <output class="model-point-reading" data-ui="${prior}-point" hidden></output>
          </figure>`).join("")}
      </div>
      <div class="model-map-foot"><p>높은 분산 영역 중 오차도 큰 비율</p><output data-ui="coordinates" hidden></output></div>
    </div>`;
  const ui = Object.fromEntries([...host.querySelectorAll("[data-ui]")].map(element => [element.dataset.ui, element]));
  host.style.setProperty("--model-variance", PALETTE.variance); host.style.setProperty("--model-error", PALETTE.error);
  host.style.setProperty("--model-overlap", PALETTE.overlap); host.style.setProperty("--model-support", PALETTE.support);
  let state, model = "cfm", inspectPoint = false, layoutDirty = true;
  let lastField, lastError, lastModel, lastPointKey, lastErrorMessage, lastTimeIndex;
  let analyses = { gaussian: null, gmm: null };
  const cache = new WeakMap();
  const redraw = () => { if (state) render(state); };
  for (const button of host.querySelectorAll("[data-model]")) button.addEventListener("click", () => { model = button.dataset.model; redraw(); });
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] };
  for (const prior of Object.keys(PRIORS)) {
    const canvas = ui[`${prior}-map`];
    canvas.addEventListener("click", event => {
      if (!state?.localIndex) return;
      const point = hitPoint(canvas, event, state.localIndex.axis.length);
      if (point) { inspectPoint = true; controls.setPoint(point); redraw(); }
    });
    canvas.addEventListener("keydown", event => {
      if (!state?.localIndex || !directions[event.key]) return;
      event.preventDefault(); inspectPoint = true;
      const [dx, dy] = directions[event.key], max = state.localIndex.axis.length - 1, clip = value => Math.max(0, Math.min(max, value));
      controls.setPoint({ ix: clip(state.point.ix + dx), iy: clip(state.point.iy + dy) }); redraw();
    });
  }
  const observer = new ResizeObserver(() => { layoutDirty = true; redraw(); });
  for (const prior of Object.keys(PRIORS)) observer.observe(ui[`${prior}-map`]);

  function prepare() {
    const { fieldFrame, errorFrame, localIndex } = state;
    if (!fieldFrame || !errorFrame) return { gaussian: null, gmm: null };
    let perError = cache.get(fieldFrame);
    if (!perError) { perError = new WeakMap(); cache.set(fieldFrame, perError); }
    let perModel = perError.get(errorFrame);
    if (!perModel) { perModel = {}; perError.set(errorFrame, perModel); }
    if (!perModel[model]) {
      perModel[model] = {};
      for (const prior of Object.keys(PRIORS)) {
        const field = fieldFrame[prior], analysis = spatialOverlap(field.density, field.variance, errorFrame.errors[prior][model]);
        if (analysis) {
          const n = localIndex.axis.length;
          analysis.raster = raster(analysis, n);
          analysis.supportBoundary = boundary(analysis.support, n);
          analysis.varianceBoundary = boundary(analysis.highV, n);
          analysis.errorBoundary = boundary(analysis.highE, n);
        }
        perModel[model][prior] = analysis;
      }
    }
    return perModel[model];
  }
  function render(next) {
    state = next;
    if (!state?.localIndex || !state.modelIndex || !state.point) return;
    const changed = lastField !== state.fieldFrame || lastError !== state.errorFrame || lastModel !== model ||
      lastErrorMessage !== state.error || lastTimeIndex !== state.timeIndex;
    const pointKey = inspectPoint ? `${state.point.ix}/${state.point.iy}` : "none";
    if (!changed && !layoutDirty && pointKey === lastPointKey) return;
    if (changed) {
      analyses = prepare();
      for (const button of host.querySelectorAll("[data-model]")) button.setAttribute("aria-pressed", String(button.dataset.model === model));
      ui.spatial.setAttribute("aria-busy", String(!state.fieldFrame || !state.errorFrame));
      for (const prior of Object.keys(PRIORS)) {
        const data = analyses[prior], output = ui[`${prior}-overlap`], note = ui[`${prior}-note`];
        output.textContent = data ? percent(data.overlap) : "—";
        note.textContent = data?.note || (state.error ? "지도를 불러오지 못했다." : !data ? "데이터 불러오는 중…" : "");
        note.hidden = !note.textContent;
        output.dataset.supportCount = data?.supportCount ?? ""; output.dataset.varianceCount = data?.varianceCount ?? "";
        output.dataset.errorCount = data?.errorCount ?? ""; output.dataset.overlapCount = data?.overlapCount ?? "";
        output.setAttribute("aria-label", data ? `${PRIORS[prior]}: 높은 분산 ${data.varianceCount}개 위치 중 큰 오차와 겹치는 위치 ${data.overlapCount}개. 겹침 ${percent(data.overlap)}. ${data.note}` : "불러오는 중");
        ui[`${prior}-map`].setAttribute("aria-label", `${PRIORS[prior]} · ${MODEL_NAMES[model]} · t=${state.time.toFixed(2)}. 분포의 95% 영역 안에서 높은 분산과 큰 오차를 비교. 겹침 ${data ? percent(data.overlap) : "—"}. 클릭하거나 방향키로 위치를 선택한다.`);
      }
    }
    for (const prior of Object.keys(PRIORS)) {
      const data = analyses[prior];
      drawMap(ui[`${prior}-map`], state.localIndex.axis, data, inspectPoint ? state.point : null, state.error ? "데이터를 읽지 못했습니다" : "불러오는 중…");
      const pointReadout = ui[`${prior}-point`]; pointReadout.hidden = !inspectPoint;
      if (inspectPoint) {
        const i = state.point.iy * state.localIndex.axis.length + state.point.ix;
        pointReadout.textContent = !data ? "—" : !data.support[i] ? "선택한 점은 비교 영역 밖" :
          `선택한 점 · 분산 ${number(state.fieldFrame[prior].variance[i])} · 오차 ${number(state.errorFrame.errors[prior][model][i])}`;
      }
    }
    ui.coordinates.hidden = !inspectPoint;
    if (inspectPoint) ui.coordinates.textContent = `x = (${state.localIndex.axis[state.point.ix]}, ${state.localIndex.axis[state.point.iy]})`;
    lastField = state.fieldFrame; lastError = state.errorFrame; lastModel = model; lastPointKey = pointKey;
    lastErrorMessage = state.error; lastTimeIndex = state.timeIndex; layoutDirty = false;
  }
  function openSpatial() { inspectPoint = true; redraw(); return ui.spatial; }
  return { render, openSpatial };
}
