import { createSpatialSurface, flatProjection } from "./spatial-surface.js?v=asymmetric-targets-1";
import { COLORS, FONT_FAMILY, VARIANCE_COLOR_STOPS, VARIANCE_GRADIENT } from "./theme.js?v=asymmetric-targets-1";

const PRIORS = ["gaussian", "gmm"];
const NAME = { gaussian: "Gaussian", gmm: "GMM" };
// Preserve the original four route colors, with distinct additions for T3/T4.
// A route keeps its color when switching between target families.
const PAIR_COLORS = [["#7139c6", "#007b79", "#315da8", "#687b17"], ["#b45309", "#be185d", "#526575", "#a92323"]];
const pairColor = (source, target) => PAIR_COLORS[source]?.[target] || COLORS.gmm;
const HEAT_COLOR = "#626d7c";
// The catalog supplies a fixed bound per target, shared by both priors and all times. Legacy
// manifests without that bound retain their original 0–12 range.
const FALLBACK_VARIANCE_LIMIT = 12;
const varianceLimit = index => Number.isFinite(Number(index?.variance_limit)) && Number(index.variance_limit) > 0
  ? Number(index.variance_limit) : FALLBACK_VARIANCE_LIMIT;
function scaleTicks(limit, colorScale = "linear") {
  const nice = value => {
    const power = 10 ** Math.floor(Math.log10(value));
    return [1, 2, 2.5, 5, 10].map(step => step * power)
      .reduce((best, candidate) => Math.abs(Math.log(candidate / value)) < Math.abs(Math.log(best / value)) ? candidate : best);
  };
  const values = colorScale === "sqrt"
    ? [...new Set([0, ...[1, 2, 3].map(i => nice(limit * (i / 4) ** 2)), limit])].filter(value => value <= limit)
    : Array.from({ length: 5 }, (_, i) => limit * i / 4);
  return values.map(value => {
    const position = colorScale === "sqrt" ? Math.sqrt(value / limit) : value / limit;
    return `<span style="left:${100 * position}%">${Number(value.toFixed(2))}</span>`;
  }).join("");
}
// One fixed spatial display multiplier for the raw conditional velocities.
// Posterior changes opacity/width only, never the vector direction or length.
const VECTOR_SCALE = .85;
const CONTEXT = { size: 240, pad: 8, center: 128, box: 256 };
const CONTEXT_STAGES = ["source", "current", "target"];
const num = (value, digits = 3) => (Math.abs(value) < .5 * 10 ** -digits ? 0 : value).toFixed(digits).replace(/^-/, "−");

function figureMarkup(prior) {
  return `<figure class="field-map" data-map="${prior}">
    <figcaption><strong><i class="field-dot ${prior}" aria-hidden="true"></i>${NAME[prior]}</strong></figcaption>
    <div class="field-components" aria-label="${NAME[prior]} source와 target 성분 연결"></div>
    <div class="field-variance-heading"><strong>속도 분산</strong><span class="field-point-value" title="선택한 위치의 조건부 속도 분산">선택점 <output data-variance aria-live="off">—</output></span></div>
    <div class="field-main-route-key">점선: 출발–도착 경로 · 굵은 화살표: 속도</div>
    <div class="field-surface"></div>
  </figure>`;
}

function valuesAt(frame, index, pointIndex, prior) {
  const field = frame[prior], order = index.pair_order[prior];
  return {
    variance: field.variance[pointIndex],
    mean: [field.velocity[pointIndex * 2], field.velocity[pointIndex * 2 + 1]],
    pairs: order.map(([source, target], k) => {
      const i = pointIndex * order.length + k;
      return { source, target, key: `${source}-${target}`, label: `S${source + 1} → T${target + 1}`, weight: field.weights[i],
        velocity: [field.pair_velocity[2 * i], field.pair_velocity[2 * i + 1]],
        color: pairColor(source, target) };
    }),
  };
}

function posteriorText(weight) {
  if (weight > 0 && weight < .001) return "<0.1%";
  if (weight < 1 && weight > .999) return ">99.9%";
  return `${(100 * weight).toFixed(1)}%`;
}

function mixtureDensity(distribution, axis) {
  const components = distribution.means.map((mean, k) => {
    const covariance = distribution.covariances[k], a = covariance[0][0], b = covariance[0][1], d = covariance[1][1];
    const determinant = a * d - b * b;
    return { mean, a, b, d, determinant, normalizer: distribution.weights[k] / (2 * Math.PI * Math.sqrt(determinant)) };
  });
  return axis.flatMap(y => axis.map(x => components.reduce((sum, c) => {
    const dx = x - c.mean[0], dy = y - c.mean[1];
    return sum + c.normalizer * Math.exp(-.5 * (c.d * dx * dx - 2 * c.b * dx * dy + c.a * dy * dy) / c.determinant);
  }, 0)));
}
function currentDistribution(source, target, t) {
  const weights = [], means = [], covariances = [], a = 1 - t;
  for (let i = 0; i < source.means.length; i++) for (let j = 0; j < target.means.length; j++) {
    weights.push(source.weights[i] * target.weights[j]);
    means.push(source.means[i].map((value, coordinate) => a * value + t * target.means[j][coordinate]));
    covariances.push(source.covariances[i].map((row, y) => row.map((value, x) => a * a * value + t * t * target.covariances[j][y][x])));
  }
  return { weights, means, covariances };
}
function densityImage(values, n) {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = n;
  const context = canvas.getContext("2d"), image = context.createImageData(n, n), peak = Math.max(...values);
  for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
    const offset = 4 * ((n - 1 - iy) * n + ix), strength = .72 * Math.sqrt(Math.max(0, values[iy * n + ix] / peak));
    for (let c = 0; c < 3; c++) image.data[offset + c] = 255 + strength * ([112, 122, 141][c] - 255);
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  // Grid samples live at coordinate endpoints, so remove the half-pixel
  // border before display interpolation to align density with endpoint dots.
  const cropped = document.createElement("canvas"); cropped.width = cropped.height = 256;
  const output = cropped.getContext("2d"); output.imageSmoothingEnabled = true; output.imageSmoothingQuality = "high";
  output.drawImage(canvas, .5, .5, n - 1, n - 1, 0, 0, 256, 256);
  return cropped.toDataURL();
}
function componentShapes(distribution, prefix, extent, unitsPerPixel) {
  const scale = CONTEXT.size / (2 * extent), px = x => CONTEXT.center + x * scale, py = y => CONTEXT.center - y * scale;
  return distribution.means.map((mean, component) => {
    const cov = distribution.covariances[component], a = cov[0][0], b = cov[0][1], d = cov[1][1];
    const discriminant = Math.hypot(a - d, 2 * b), angle = -.5 * Math.atan2(2 * b, a - d) * 180 / Math.PI;
    const rx = Math.sqrt(Math.max(0, (a + d + discriminant) / 2)) * scale;
    const ry = Math.sqrt(Math.max(0, (a + d - discriminant) / 2)) * scale;
    const cx = px(mean[0]), cy = py(mean[1]), cross = 2.6 * unitsPerPixel;
    return `<g data-component="${component}"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${angle} ${cx} ${cy})"/><path class="field-component-center" d="M${cx-cross} ${cy-cross}L${cx+cross} ${cy+cross}M${cx-cross} ${cy+cross}L${cx+cross} ${cy-cross}"/><text x="${cx + 5 * unitsPerPixel}" y="${cy - 7 * unitsPerPixel}">${prefix}${component + 1}</text></g>`;
  }).join("");
}

function clipContextSegment(start, end) {
  const lo = CONTEXT.pad, hi = lo + CONTEXT.size, dx = end[0] - start[0], dy = end[1] - start[1];
  let enter = 0, exit = 1;
  for (const [p, q] of [[-dx, start[0] - lo], [dx, hi - start[0]], [-dy, start[1] - lo], [dy, hi - start[1]]]) {
    if (Math.abs(p) < 1e-12) { if (q < 0) return null; continue; }
    const ratio = q / p;
    if (p < 0) enter = Math.max(enter, ratio); else exit = Math.min(exit, ratio);
    if (enter > exit) return null;
  }
  return { start: [start[0] + enter * dx, start[1] + enter * dy], end: [start[0] + exit * dx, start[1] + exit * dy], enter, exit };
}

function contextArrow(start, end, unitsPerPixel, targetOutside, radius) {
  const clipped = clipContextSegment(start, end);
  if (!clipped) return "";
  const [sx, sy] = clipped.start, [ex, ey] = clipped.end;
  const dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy);
  if (length < 1e-10) return "";
  const ux = dx / length, uy = dy / length, visibleLength = Math.hypot(ex - sx, ey - sy);
  let path = visibleLength > .3 * unitsPerPixel ? `M${sx} ${sy}L${ex} ${ey}` : "";
  const inset = targetOutside ? Math.min(4 * unitsPerPixel, visibleLength / 3) : (radius + 3) * unitsPerPixel;
  for (const distance of targetOutside ? [0, 8 * unitsPerPixel] : [0]) {
    const room = visibleLength - inset - distance;
    if (room < .5 * unitsPerPixel) continue;
    const head = Math.min(10 * unitsPerPixel, room * .65), tx = ex - ux * (inset + distance), ty = ey - uy * (inset + distance);
    path += `M${tx - ux * head - uy * head * .48} ${ty - uy * head + ux * head * .48}L${tx} ${ty}L${tx - ux * head + uy * head * .48} ${ty - uy * head - ux * head * .48}`;
  }
  // A route touching only the boundary has zero visible length: leave the
  // current point and outside-range note, rather than inventing a shaft.
  return path;
}

function routeMarkup(source, target) {
  const color = pairColor(source, target);
  return `<button type="button" class="field-route" data-route="${source}-${target}" data-source="${source}" data-target="${target}" style="--route-color:${color}" aria-label="Source ${source + 1}에서 Target ${target + 1}로 연결되는 조건부 속도 강조">
    <i class="field-route-swatch" aria-hidden="true"></i><span>S${source + 1}<span aria-hidden="true">→</span>T${target + 1}</span><span class="field-route-weight" aria-live="off">—</span></button>`;
}

function arrow(plane, x0, y0, x1, y1, color, width, dashed = false) {
  const { ctx, left, top, right, bottom } = plane;
  const dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy);
  if (length < .65) return;
  const ux = dx / length, uy = dy / length;
  const truncated = x1 < left || x1 > right || y1 < top || y1 > bottom;
  let tx = x1, ty = y1;
  if (truncated) {
    // Keep a visible head just inside the plot. The second chevron indicates
    // that the raw vector continues beyond the displayed spatial domain.
    const inset = 8;
    const cuts = [1];
    if (dx > 0) cuts.push((right - inset - x0) / dx);
    if (dx < 0) cuts.push((left + inset - x0) / dx);
    if (dy > 0) cuts.push((bottom - inset - y0) / dy);
    if (dy < 0) cuts.push((top + inset - y0) / dy);
    const fraction = Math.max(0, Math.min(...cuts));
    tx = Math.max(left + inset, Math.min(right - inset, x0 + fraction * dx));
    ty = Math.max(top + inset, Math.min(bottom - inset, y0 + fraction * dy));
  }
  const visibleLength = (tx - x0) * ux + (ty - y0) * uy;
  const head = truncated ? 12 : Math.min(12, length * .34);
  // At the edge an outward vector has no visible shaft. Draw its outward
  // continuation glyph without fabricating a segment in the reverse direction.
  if (!truncated || visibleLength > 15) {
    for (const [stroke, lineWidth] of [["#ffffff", width + 4], [color, width]]) {
      ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth;
      ctx.lineCap = dashed && stroke === "#ffffff" ? "butt" : "round";
      ctx.setLineDash(dashed ? [10, 6] : []);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(tx, ty); ctx.stroke();
    }
  }
  ctx.setLineDash([]); ctx.lineCap = "round";
  for (const [stroke, lineWidth] of [["#ffffff", width + 4], [color, width]]) {
    ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const distance of truncated ? [0, 11] : [0]) {
      const hx = tx - ux * distance, hy = ty - uy * distance;
      ctx.moveTo(hx - ux * head - uy * head * .48, hy - uy * head + ux * head * .48);
      ctx.lineTo(hx, hy);
      ctx.lineTo(hx - ux * head + uy * head * .48, hy - uy * head - ux * head * .48);
    }
    ctx.stroke();
  }
}

function drawVelocities(plane, point, values, axis, activePair = null) {
  if (!plane) return;
  const { ctx, left, top, right, bottom } = plane;
  const xx = axis[point.ix], yy = axis[point.iy];
  const z = plane.mode === "surface" ? plane.heightAt(xx, yy) : 0;
  const origin = plane.project(xx, yy, z), ox = origin.x, oy = origin.y;
  ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const pair of [...values.pairs].sort((a, b) => (a.key === activePair) - (b.key === activePair) || a.weight - b.weight)) {
    if (pair.weight <= 0) continue;
    const weight = Math.min(1, Math.max(0, pair.weight));
    const tip = plane.project(xx + VECTOR_SCALE * pair.velocity[0], yy + VECTOR_SCALE * pair.velocity[1], z), tx = tip.x, ty = tip.y;
    const highlighted = pair.key === activePair;
    const crowded = values.pairs.length > 4;
    // Retain every positive-posterior route. With six/eight routes, use
    // thinner low-probability strokes so they do not conceal the main paths.
    ctx.globalAlpha = activePair ? (highlighted ? 1 : crowded ? .18 : .24) : crowded ? .22 + .78 * Math.sqrt(weight) : .65 + .35 * Math.sqrt(weight);
    const width = crowded ? 1.8 + 4.2 * Math.sqrt(weight) : 3 + 3 * weight;
    arrow(plane, ox, oy, tx, ty, pair.color, width + (highlighted ? 1.5 : 0));
  }
  ctx.globalAlpha = activePair ? .5 : 1;
  const meanTip = plane.project(xx + VECTOR_SCALE * values.mean[0], yy + VECTOR_SCALE * values.mean[1], z), mx = meanTip.x, my = meanTip.y;
  arrow(plane, ox, oy, mx, my, "#111111", 3.2, true);
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(ox, oy, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff"; ctx.fill(); ctx.strokeStyle = "#111111"; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

function drawSelectedRoute(plane, point, pair, axis, time, markers = false) {
  if (!plane || plane.mode !== "flat" || !pair) return;
  const { ctx, left, top, right, bottom } = plane;
  const xx = axis[point.ix], yy = axis[point.iy];
  const start = plane.project(xx - time * pair.velocity[0], yy - time * pair.velocity[1]);
  const end = plane.project(xx + (1 - time) * pair.velocity[0], yy + (1 - time) * pair.velocity[1]);
  ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
  if (!markers) {
    ctx.setLineDash([4, 6]); ctx.lineCap = "butt";
    for (const [stroke, width] of [["#fff", 6], [pair.color, 2]]) {
      ctx.strokeStyle = stroke; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    }
  } else {
    ctx.setLineDash([]);
    for (const [position, label, hollow] of [[start, `S${pair.source + 1} 출발`, true], [end, `T${pair.target + 1} 도착`, false]]) {
      const inside = position.x >= left && position.x <= right && position.y >= top && position.y <= bottom;
      if (inside) {
        ctx.beginPath(); ctx.arc(position.x, position.y, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = hollow ? "#fff" : pair.color; ctx.fill();
        ctx.lineWidth = hollow ? 2.8 : 2.5; ctx.strokeStyle = hollow ? pair.color : "#fff"; ctx.stroke();
      }
      ctx.font = `600 14px ${FONT_FAMILY}`; ctx.textBaseline = "middle";
      const text = label + (inside ? "" : " (범위 밖)"), width = ctx.measureText(text).width;
      let tx = position.x + 11;
      if (tx + width > right - 5) tx = position.x - width - 11;
      tx = Math.max(left + 5, Math.min(right - width - 5, tx));
      const ty = Math.max(top + 13, Math.min(bottom - 11, position.y + (hollow ? -14 : 17)));
      ctx.textAlign = "left"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 4.5; ctx.strokeText(text, tx, ty);
      ctx.fillStyle = pair.color; ctx.fillText(text, tx, ty);
    }
    const present = plane.project(xx, yy);
    ctx.beginPath(); ctx.arc(present.x, present.y, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = "#111"; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}

function contextMarkup(prior, pairOrder) {
  return `<div class="field-context-title">선택한 위치를 지나는 평균 경로</div>
        <div class="field-context-stages">${CONTEXT_STAGES.map(stage => `<div class="field-context-stage" data-context-stage="${stage}"><div class="field-context-heading"><strong>${{ source: "출발", current: "현재", target: "도착" }[stage]}</strong><small ${stage === "current" ? "data-context-time" : ""}>${stage === "source" ? "t = 0" : stage === "target" ? "t = 1" : ""}</small></div><svg class="field-context" data-context-plot="${stage}" viewBox="0 0 ${CONTEXT.box} ${CONTEXT.box}" ${stage === "current" ? 'role="group" tabindex="0" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Enter Space Escape"' : 'role="img"'} aria-label="${NAME[prior]} ${{ source: "출발 분포와 출발 조건부 평균", current: "현재 분포와 조건부 평균 경로. 마우스로 위치 이동, 클릭으로 고정. 방향키로 이동, Enter 또는 Space로 고정 전환, Escape로 해제.", target: "도착 분포와 도착 조건부 평균" }[stage]}"></svg></div>`).join("")}</div>
        <div class="field-context-caption"><span class="field-context-marker-row"><b>조건부 평균</b><span><i class="field-marker-source" aria-hidden="true"></i>출발</span><span><i class="field-marker-target" aria-hidden="true"></i>도착</span></span><span class="field-context-marker-row"><span><i class="field-marker-current" aria-hidden="true"></i>현재 위치</span><span><i class="field-marker-component" aria-hidden="true"></i>성분 평균</span></span></div>
        <div class="field-context-range"><span data-context-range></span><span data-context-outside>범위 밖 점 생략</span></div>
        <div class="field-route-list" aria-label="성분쌍과 선택한 위치에서의 조건부 확률">${pairOrder.map(([source, target]) => routeMarkup(source, target)).join("")}</div>`;
}

export function createFieldScene(host, controls) {
  host.style.setProperty("--field-heatmap", HEAT_COLOR);
  host.style.setProperty("--field-heatmap-gradient", VARIANCE_GRADIENT);
  host.dataset.pointPinned = "false";
  host.innerHTML = `<div class="field-toolbar"><div class="field-view-controls" role="group" aria-label="분산 지도 표현"><span class="field-view-label">분산지도</span><button type="button" data-field-view="flat" aria-pressed="true">평면</button><button type="button" data-field-view="surface" aria-pressed="false">입체</button><span class="field-view-hint" hidden>높이: 속도 분산 · 드래그로 회전</span></div>
    <div class="field-pin-controls"><span class="field-pin-status" role="status" aria-live="polite"><i aria-hidden="true"></i><span data-pin-status>클릭해 좌표 고정</span></span><button type="button" class="field-unpin" disabled>고정 해제</button></div></div>
    <div class="field-stage" aria-busy="true"><p class="field-loading" role="status">지도를 불러오는 중…</p>
    <div class="field-body" inert>
      <div class="field-maps">${PRIORS.map(figureMarkup).join("")}</div>
      <div class="field-footer">
        <div class="field-scale" aria-label="분산 색상 범위 0부터 12, 선택한 타깃의 두 prior와 모든 시간에 공통"><span>분산</span><div class="field-scale-ramp" aria-hidden="true"><i></i><div class="field-scale-ticks">${scaleTicks(FALLBACK_VARIANCE_LIMIT)}</div></div><span class="field-scale-fixed">타깃별 고정</span></div>
        <span class="field-coords" aria-live="off"></span>
      </div>
      <div class="field-legend">
        <span><i class="field-conditional-key" aria-hidden="true"></i>조건부 속도</span><span><i class="field-marginal-key" aria-hidden="true"></i>평균 속도</span><span title="선택한 위치에서 성분쌍의 조건부 확률 (posterior)">굵기·진하기: 확률</span><span class="field-continuation-key">겹화살촉: 범위 밖</span>
        <span class="field-vector-scale"><i aria-hidden="true"></i>속도 1</span>
      </div>
      <span class="field-keyboard-status field-sr-only" role="status" aria-live="polite"></span>
    </div></div>`;
  const find = selector => host.querySelector(selector);
  let mode = "flat", camera = { az: -.72, el: .7 };
  const maps = new Map([...host.querySelectorAll("[data-map]")].map(node => {
    const view = createSpatialSurface(node.querySelector(".field-surface"), { label: `${NAME[node.dataset.map]} 속도 분산 지도`, onCamera: next => { camera = next; controls.invalidate(); }, onInvalidate: controls.invalidate });
    view.canvas.setAttribute("role", "group");
    view.canvas.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown Enter Space Escape");
    view.canvas.setAttribute("aria-label", `${NAME[node.dataset.map]} 속도 분산 지도. 마우스로 위치 이동, 클릭으로 좌표 고정. 방향키로 이동, Enter 또는 Space로 고정 전환, Escape로 고정 해제.`);
    return [node.dataset.map, { node, view, canvas: view.canvas }];
  }));
  // Reserve the complete experiment layout before any frame is fetched, so
  // a deep link below this section cannot move when its data becomes ready.
  for (const [prior, { node }] of maps) {
    const pairs = prior === "gaussian" ? [[0, 0], [0, 1]] : [[0, 0], [0, 1], [1, 0], [1, 1]];
    node.querySelector(".field-components").innerHTML = contextMarkup(prior, pairs);
  }
  for (const button of host.querySelectorAll("[data-field-view]")) button.addEventListener("click", () => { mode = button.dataset.fieldView; controls.invalidate(); });
  let current, ready = false, pendingPoint = null, hoverFrame = 0, announceKeyboard = false;
  // One lock for the shared coordinate: time, camera, and route focus do not
  // release it. Deliberate selections from other scenes can still update it.
  let pointPinned = false, selectionCanvas = null;
  const visibleRect = rect => rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  // A paused page can reveal the lower maps without changing the time. Paint
  // newly visible subpanels while retaining their existing layout dimensions.
  const panelObserver = new IntersectionObserver(entries => {
    if (current && entries.some(entry => entry.isIntersecting)) controls.invalidate();
  });
  for (const { node } of maps.values()) for (const selector of [".field-components", ".field-surface"]) panelObserver.observe(node.querySelector(selector));
  let routeSetup = null, routeIndex = null, hoveredRoute = null, focusedRoute = null, shownVarianceKey = null;
  const activeRoute = () => hoveredRoute || focusedRoute;
  function setRoute(kind, route) {
    if (kind === "hover") hoveredRoute = route; else focusedRoute = route;
    controls.invalidate();
  }
  const contextCache = new Map(), endpointImages = new Map(), contextParts = new Map(), contextRenderKeys = new Map();
  function ensureRoutes(setup, index) {
    if (!setup || (routeSetup === setup && routeIndex === index)) return;
    cancelPendingPoint();
    hoveredRoute = null; focusedRoute = null;
    const previousPlots = Object.fromEntries(PRIORS.map(prior => [prior, contextParts.get(prior)?.current.svg]));
    const focusedElement = host.ownerDocument.activeElement;
    routeSetup = setup; routeIndex = index;
    contextCache.clear(); endpointImages.clear(); contextParts.clear(); contextRenderKeys.clear();
    const maxPairs = Math.max(...PRIORS.map(prior => index.pair_order[prior].length));
    for (const [prior, { node }] of maps) {
      const componentHost = node.querySelector(".field-components");
      componentHost.style.setProperty("--field-route-rows", Math.ceil(maxPairs / 4));
      componentHost.style.setProperty("--field-route-rows-narrow", Math.ceil(maxPairs / 2));
      componentHost.innerHTML = contextMarkup(prior, index.pair_order[prior]);
      const parts = {};
      for (const stage of CONTEXT_STAGES) {
        const svg = componentHost.querySelector(`[data-context-plot="${stage}"]`), { pad, size, center: mid } = CONTEXT;
        const clipId = `field-context-${prior}-${stage}`;
        // Keep static images, axes and component ellipses in persistent SVG
        // layers. Time/point changes replace only the small route layer.
        svg.innerHTML = `<defs><clipPath id="${clipId}"><rect x="${pad}" y="${pad}" width="${size}" height="${size}"/></clipPath></defs><image data-density-image x="${pad}" y="${pad}" width="${size}" height="${size}"/><path class="field-mini-axis" d="M${pad} ${mid}H${pad + size}M${mid} ${pad}V${pad + size}"/><rect class="field-mini-frame" x="${pad}" y="${pad}" width="${size}" height="${size}"/><g data-endpoint="${stage}"></g><g data-route-layer></g>${stage === "current" ? '<circle class="field-context-current"/>' : ""}`;
        parts[stage] = { svg, image: svg.querySelector("[data-density-image]"), components: svg.querySelector("[data-endpoint]"), routes: svg.querySelector("[data-route-layer]"), point: svg.querySelector(".field-context-current"), imageURL: null, componentKey: null };
      }
      contextParts.set(prior, parts);
      const currentPlot = componentHost.querySelector('[data-context-plot="current"]');
      if (selectionCanvas === previousPlots[prior]) selectionCanvas = currentPlot;
      if (focusedElement === previousPlots[prior]) currentPlot.focus({ preventScroll: true });
      bindPointInput(currentPlot, { mode: "flat", dragging: false, hitPoint: event => {
        const matrix = currentPlot.getScreenCTM();
        if (!matrix || !current?.localIndex) return null;
        const cursor = currentPlot.createSVGPoint(); cursor.x = event.clientX; cursor.y = event.clientY;
        const point = cursor.matrixTransform(matrix.inverse()), { pad, size } = CONTEXT;
        if (point.x < pad || point.x > pad + size || point.y < pad || point.y > pad + size) return null;
        const last = current.localIndex.axis.length - 1;
        return { ix: Math.round((point.x - pad) / size * last), iy: Math.round((pad + size - point.y) / size * last) };
      } });
      for (const button of componentHost.querySelectorAll("[data-route]")) {
        const route = { prior, key: button.dataset.route, source: Number(button.dataset.source), target: Number(button.dataset.target) };
        button.addEventListener("pointerenter", () => setRoute("hover", route));
        button.addEventListener("pointerleave", () => setRoute("hover", null));
        button.addEventListener("focus", () => setRoute("focus", route));
        button.addEventListener("blur", () => setRoute("focus", null));
      }
    }
  }
  function contextImages(prior, extent) {
    const key = `${prior}/${current.timeIndex}/${extent}`;
    const { setup, localIndex: index, fieldFrame: frame, time } = current;
    const axis = extent === 4 ? index.axis : Array.from({ length: index.axis.length }, (_, i) => -extent + i * 2 * extent / (index.axis.length - 1));
    const source = setup.priors[prior], target = setup.target;
    const sourceKey = `${prior}/${extent}`, targetKey = `target/${extent}`;
    if (!endpointImages.has(sourceKey)) endpointImages.set(sourceKey, densityImage(mixtureDensity(source, axis), axis.length));
    if (!endpointImages.has(targetKey)) endpointImages.set(targetKey, densityImage(mixtureDensity(target, axis), axis.length));
    if (!contextCache.has(key)) {
      const values = extent === 4 ? frame[prior].density : mixtureDensity(currentDistribution(source, target, time), axis);
      if (contextCache.size >= 40) contextCache.delete(contextCache.keys().next().value);
      contextCache.set(key, densityImage(values, axis.length));
    }
    return [endpointImages.get(sourceKey), contextCache.get(key), endpointImages.get(targetKey)];
  }
  function updateRoutes(prior, node, details, extent) {
    const active = activeRoute(), selected = active?.prior === prior ? active : null;
    const { setup, localIndex: index, time, point } = current;
    const parts = contextParts.get(prior), plots = Object.fromEntries(CONTEXT_STAGES.map(stage => [stage, parts[stage].svg]));
    const widths = CONTEXT_STAGES.map(stage => plots[stage].getBoundingClientRect().width);
    if (widths.some(width => width < 1)) return;
    const renderKey = `${current.timeIndex}/${point.ix}/${point.iy}/${extent}/${selected?.key || ""}/${widths.map(width => width.toFixed(2)).join("/")}`;
    if (contextRenderKeys.get(prior) === renderKey) return;
    contextRenderKeys.set(prior, renderKey);
    const units = Object.fromEntries(CONTEXT_STAGES.map((stage, i) => [stage, CONTEXT.box / widths[i]]));
    const xx = index.axis[point.ix], yy = index.axis[point.iy], scale = CONTEXT.size / (2 * extent);
    const { center: mid } = CONTEXT;
    const plotPoint = (x, y) => [mid + x * scale, mid - y * scale];
    const center = plotPoint(xx, yy), images = contextImages(prior, extent);
    const clipId = stage => `field-context-${prior}-${stage}`;
    const routes = { source: [], current: [], target: [] };
    let outside = false;
    for (const pair of [...details.pairs].sort((a, b) => (a.key === selected?.key) - (b.key === selected?.key) || a.weight - b.weight)) {
      // These are conditional endpoint means, not the mixture component means.
      const x0 = xx - time * pair.velocity[0], y0 = yy - time * pair.velocity[1];
      const x1 = xx + (1 - time) * pair.velocity[0], y1 = yy + (1 - time) * pair.velocity[1];
      const start = plotPoint(x0, y0), end = plotPoint(x1, y1);
      const highlighted = selected?.key === pair.key, crowded = details.pairs.length > 4, weight = Math.max(0, Math.min(1, pair.weight));
      const opacity = selected ? (highlighted ? 1 : .12) : crowded ? .2 + .75 * Math.sqrt(weight) : .5 + .45 * Math.sqrt(weight);
      const width = (crowded ? 1.6 + 2.1 * Math.sqrt(weight) : 2.2 + 1.5 * weight) + (highlighted ? .6 : 0), radius = highlighted ? 2.7 : 2.3;
      const sourceOutside = Math.abs(x0) > extent || Math.abs(y0) > extent;
      const targetOutside = Math.abs(x1) > extent || Math.abs(y1) > extent;
      if ((sourceOutside || targetOutside) && (!selected || highlighted)) outside = true;
      for (const stage of CONTEXT_STAGES) {
        const startDot = !sourceOutside && stage !== "target" ? `<circle class="field-context-source" data-conditional-endpoint="source" cx="${start[0]}" cy="${start[1]}" r="${radius * units[stage]}"/>` : "";
        const endDot = !targetOutside && stage !== "source" ? `<circle data-conditional-endpoint="target" cx="${end[0]}" cy="${end[1]}" r="${radius * units[stage]}"/>` : "";
        // A spatial path is drawn only in the current panel's one coordinate
        // frame. Reference panels intentionally use smaller pixel scales.
        const path = stage === "current" ? contextArrow(start, end, units.current, targetOutside, radius) : "";
        routes[stage].push(`<g class="field-context-route" data-context-route="${pair.key}" clip-path="url(#${clipId(stage)})" style="--route-color:${pair.color};opacity:${opacity}">${path ? `<path class="field-context-path-halo" d="${path}" style="stroke-width:${width + 2.6}"/><path d="${path}" style="stroke-width:${width}"/>` : ""}${startDot}${endDot}</g>`);
      }
    }
    for (const [i, stage] of CONTEXT_STAGES.entries()) {
      const part = parts[stage], componentKey = `${extent}/${widths[i].toFixed(2)}`;
      if (part.imageURL !== images[i]) { part.image.setAttribute("href", images[i]); part.imageURL = images[i]; }
      if (part.componentKey !== componentKey) {
        part.svg.style.setProperty("--field-context-font-size", `${14 * units[stage]}px`);
        part.components.innerHTML = stage === "source" ? componentShapes(setup.priors[prior], "S", extent, units.source) : stage === "target" ? componentShapes(setup.target, "T", extent, units.target) : "";
        part.componentKey = componentKey;
      }
      part.routes.innerHTML = routes[stage].join("");
      if (part.point) {
        part.point.setAttribute("cx", center[0]); part.point.setAttribute("cy", center[1]); part.point.setAttribute("r", 3 * units.current);
      }
    }
    plots.current.dataset.ix = point.ix; plots.current.dataset.iy = point.iy;
    node.querySelector("[data-context-time]").textContent = `t = ${num(time, 4)}`;
    node.querySelector("[data-context-range]").textContent = `축 ±${extent} 고정`;
    node.querySelector("[data-context-range]").title = "모든 분포는 같은 좌표 범위를 사용하며, 현재 분포를 더 크게 표시합니다.";
    const outsideNote = node.querySelector("[data-context-outside]");
    outsideNote.style.visibility = outside ? "visible" : "hidden";
    outsideNote.title = "범위 밖 조건부 평균은 점을 옮기지 않고 생략하며, 경로는 경계에서 자릅니다.";
    for (const button of node.querySelectorAll("[data-route]")) {
      const pair = details.pairs.find(item => item.key === button.dataset.route);
      button.querySelector(".field-route-weight").textContent = posteriorText(pair.weight);
      button.classList.toggle("is-active", selected?.key === pair.key);
      button.setAttribute("aria-label", `${pair.label}, 조건부 확률 ${posteriorText(pair.weight)}, 조건부 속도 강조`);
    }
    for (const endpoint of ["source", "target"]) for (const component of node.querySelectorAll(`[data-endpoint="${endpoint}"] [data-component]`)) {
      const highlight = selected && Number(component.dataset.component) === selected[endpoint];
      component.classList.toggle("is-active", Boolean(highlight));
      component.style.setProperty("--component-color", highlight ? pairColor(selected.source, selected.target) : "#7b8494");
    }
  }

  function cancelPendingPoint() {
    cancelAnimationFrame(hoverFrame);
    hoverFrame = 0; pendingPoint = null;
  }
  function setPointPinned(pinned, point = null) {
    // A hover scheduled before the click must never overwrite its pinned point.
    cancelPendingPoint();
    pointPinned = pinned;
    host.dataset.pointPinned = String(pinned);
    find("[data-pin-status]").textContent = pinned ? "좌표 고정" : "클릭해 좌표 고정";
    find(".field-unpin").disabled = !pinned;
    announceKeyboard = false;
    if (point) controls.setPoint(point);
    // setPoint intentionally skips duplicate coordinates; pin UI still changes.
    controls.invalidate();
  }
  find(".field-unpin").addEventListener("click", () => {
    setPointPinned(false);
    selectionCanvas?.focus({ preventScroll: true });
  });
  host.ownerDocument.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !pointPinned || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    setPointPinned(false);
  });
  function queuePoint(view, event) {
    if (!ready || pointPinned || view.dragging) return;
    const point = view.hitPoint(event);
    if (!point) return;
    pendingPoint = { point, setup: current.setup, index: current.localIndex };
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      const next = pendingPoint; pendingPoint = null;
      if (!ready || pointPinned || !next || next.setup !== current.setup || next.index !== current.localIndex
        || (next.point.ix === current.point.ix && next.point.iy === current.point.iy)) return;
      announceKeyboard = false;
      controls.setPoint(next.point);
    });
  }

  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  function bindPointInput(canvas, view) {
    let touchPointer = null;
    canvas.addEventListener("pointermove", event => {
      if (view.dragging || (view.mode === "surface" && event.buttons) || (event.pointerType === "touch" && touchPointer !== event.pointerId)) return;
      queuePoint(view, event);
    });
    canvas.addEventListener("pointerdown", event => {
      if (!ready || event.button !== 0) return;
      cancelPendingPoint();
      if (view.mode === "surface") return;
      if (event.pointerType !== "mouse") {
        touchPointer = event.pointerId;
        canvas.setPointerCapture(event.pointerId);
      }
      queuePoint(view, event);
    });
    canvas.addEventListener("click", event => {
      // The renderer suppresses clicks after a 3D camera drag in capture phase.
      if (!ready || view.dragging || event.defaultPrevented || event.button !== 0) return;
      const point = view.hitPoint(event);
      if (!point) return;
      selectionCanvas = canvas;
      canvas.focus({ preventScroll: true });
      setPointPinned(true, point);
    });
    const finishPointer = event => {
      if (touchPointer !== event.pointerId) return;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      touchPointer = null;
    };
    canvas.addEventListener("pointerup", finishPointer);
    canvas.addEventListener("pointercancel", finishPointer);
    canvas.addEventListener("lostpointercapture", event => { if (touchPointer === event.pointerId) touchPointer = null; });
    canvas.addEventListener("keydown", event => {
      if (!ready || event.isComposing) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (event.repeat) return;
        selectionCanvas = canvas;
        setPointPinned(!pointPinned);
        return;
      }
      if (!moves[event.key]) return;
      event.preventDefault(); cancelPendingPoint();
      selectionCanvas = canvas;
      const [dx, dy] = moves[event.key], clamp = value => Math.max(0, Math.min(current.localIndex.axis.length - 1, value));
      const next = { ix: clamp(current.point.ix + dx), iy: clamp(current.point.iy + dy) };
      if (next.ix === current.point.ix && next.iy === current.point.iy) return;
      announceKeyboard = true;
      controls.setPoint(next);
    });
  }
  for (const { canvas, view } of maps.values()) bindPointInput(canvas, view);

  function render(ctx) {
    current = ctx;
    if (controls.isVisible?.("field") === false) return;
    const { localIndex: index, fieldFrame: frame, point } = ctx;
    ready = Boolean(index && frame && frame.time_index === ctx.timeIndex);
    find(".field-stage").setAttribute("aria-busy", String(!ready)); find(".field-loading").hidden = ready;
    find(".field-body").inert = !ready;
    if (!ready) { cancelPendingPoint(); find(".field-loading").textContent = ctx.error ? "지도를 불러오지 못했습니다." : "지도를 불러오는 중…"; return; }
    ensureRoutes(ctx.setup, index);
    const limit = varianceLimit(index), colorScale = index.variance_color_scale === "sqrt" ? "sqrt" : "linear";
    const varianceKey = `${limit}/${colorScale}`;
    if (shownVarianceKey !== varianceKey) {
      find(".field-scale-ticks").innerHTML = scaleTicks(limit, colorScale);
      const description = `분산 색상 범위 0부터 ${limit}, 선택한 타깃의 두 prior와 모든 시간에 공통. ${colorScale === "sqrt" ? "색은 제곱근 눈금이며, 높이와 수치는 원래 분산입니다." : "색상은 선형 눈금입니다."}`;
      find(".field-scale").setAttribute("aria-label", description);
      find(".field-scale").title = description;
      find(".field-scale-fixed").textContent = colorScale === "sqrt" ? "색: 제곱근 눈금" : "타깃별 고정";
      host.dataset.varianceLimit = String(limit);
      host.dataset.varianceColorScale = colorScale;
      shownVarianceKey = varianceKey;
    }
    const pointIndex = point.iy * index.axis.length + point.ix;
    const details = Object.fromEntries(PRIORS.map(prior => [prior, valuesAt(frame, index, pointIndex, prior)]));
    // The marginal source/target shapes and coordinate scale must not move
    // when the selected point changes. Clip out-of-domain paths instead.
    const contextExtent = Math.max(Math.abs(index.axis[0]), Math.abs(index.axis.at(-1)));
    for (const button of host.querySelectorAll("[data-field-view]")) button.setAttribute("aria-pressed", String(button.dataset.fieldView === mode));
    find(".field-view-hint").hidden = mode === "flat";
    find(".field-body").dataset.view = mode;
    let rulerLength = 0;
    for (const [prior, { node, view }] of maps) {
      const mapRect = node.querySelector(".field-surface").getBoundingClientRect();
      const contextVisible = visibleRect(node.querySelector(".field-components").getBoundingClientRect()), mapVisible = visibleRect(mapRect);
      node.dataset.mapVisible = String(mapVisible); node.dataset.contextVisible = String(contextVisible);
      const plane = mapVisible ? view.render({ axis: index.axis, values: frame[prior].variance, limit, kind: "variance", color: HEAT_COLOR, colorStops: VARIANCE_COLOR_STOPS, colorScale, mode, camera, point, playing: Boolean(ctx.playing) }) : null;
      const active = activeRoute(), activeKey = active?.prior === prior ? active.key : null;
      const activePair = details[prior].pairs.find(pair => pair.key === activeKey);
      node.querySelector(".field-main-route-key").classList.toggle("is-active", Boolean(activePair && plane?.mode === "flat"));
      drawSelectedRoute(plane, point, activePair, index.axis, ctx.time);
      drawVelocities(plane, point, details[prior], index.axis, activeKey);
      drawSelectedRoute(plane, point, activePair, index.axis, ctx.time, true);
      const contextStart = performance.now();
      if (contextVisible) updateRoutes(prior, node, details[prior], contextExtent);
      node.dataset.contextMs = (performance.now() - contextStart).toFixed(1);
      node.querySelector("[data-variance]").textContent = num(details[prior].variance);
      rulerLength = flatProjection(mapRect.width, mapRect.height, index.axis).side * VECTOR_SCALE / (index.axis.at(-1) - index.axis[0]);
    }
    find(".field-vector-scale").hidden = mode === "surface";
    find(".field-vector-scale i").style.width = `${rulerLength}px`;
    const positionText = `x = (${num(index.axis[point.ix])}, ${num(index.axis[point.iy])})`;
    find(".field-coords").textContent = positionText;
    if (announceKeyboard) {
      find(".field-keyboard-status").textContent = `${pointPinned ? "좌표 고정. " : ""}${positionText}. Gaussian 분산 ${num(details.gaussian.variance)}, GMM 분산 ${num(details.gmm.variance)}.`;
      announceKeyboard = false;
    }
  }
  return { render };
}
