import { heatmap, hitPoint } from "./plots.js?v=spatial-overlap-1";
import { COLORS } from "./theme.js?v=spatial-overlap-1";

const PRIORS = ["gaussian", "gmm"];
const NAME = { gaussian: "Gaussian", gmm: "GMM" };
const PAIR_COLORS = [["#7139c6", "#007b79"], ["#b45309", "#be185d"]];
const HEAT_COLOR = "#626d7c";
// Exported data at 73b6a33: max total variance over both priors and all 21
// complete grids is 10.60914. Keep the same zero-based range at every time.
const VARIANCE_LIMIT = 12;
// One fixed spatial display multiplier for the raw conditional velocities.
// Posterior changes opacity/width only, never the vector direction or length.
const VECTOR_SCALE = .85;
const num = (value, digits = 3) => (Math.abs(value) < .5 * 10 ** -digits ? 0 : value).toFixed(digits).replace(/^-/, "−");

function figureMarkup(prior) {
  return `<figure class="field-map" data-map="${prior}">
    <figcaption><strong><i class="field-dot ${prior}" aria-hidden="true"></i>${NAME[prior]}</strong><span class="field-point-value">분산 <span data-variance>—</span></span></figcaption>
    <canvas tabindex="0" role="group" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" aria-label="${NAME[prior]} 속도 분산 지도. 마우스를 움직이거나 터치하여 위치를 선택하세요. 방향키로도 이동할 수 있습니다."></canvas>
  </figure>`;
}

function valuesAt(frame, index, pointIndex, prior) {
  const field = frame[prior], order = index.pair_order[prior];
  return {
    variance: field.variance[pointIndex],
    mean: [field.velocity[pointIndex * 2], field.velocity[pointIndex * 2 + 1]],
    pairs: order.map(([source, target], k) => {
      const i = pointIndex * order.length + k;
      return { label: `${source + 1}/${target + 1}`, weight: field.weights[i],
        velocity: [field.pair_velocity[2 * i], field.pair_velocity[2 * i + 1]],
        color: PAIR_COLORS[source]?.[target] || COLORS.gmm };
    }),
  };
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

function drawVelocities(plane, point, values, axis) {
  if (!plane) return;
  const { ctx, left, top, side, x, y } = plane;
  const xx = axis[point.ix], yy = axis[point.iy], ox = x(xx), oy = y(yy);
  ctx.save(); ctx.beginPath(); ctx.rect(left, top, side, side); ctx.clip();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const pair of [...values.pairs].sort((a, b) => a.weight - b.weight)) {
    if (pair.weight <= 0) continue;
    const weight = Math.min(1, Math.max(0, pair.weight));
    const tx = x(xx + VECTOR_SCALE * pair.velocity[0]), ty = y(yy + VECTOR_SCALE * pair.velocity[1]);
    ctx.globalAlpha = .65 + .35 * Math.sqrt(weight);
    arrow(plane, ox, oy, tx, ty, pair.color, 3 + 3 * weight);
  }
  ctx.globalAlpha = 1;
  const mx = x(xx + VECTOR_SCALE * values.mean[0]), my = y(yy + VECTOR_SCALE * values.mean[1]);
  arrow(plane, ox, oy, mx, my, "#111111", 3.2, true);
  ctx.beginPath(); ctx.arc(ox, oy, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff"; ctx.fill(); ctx.strokeStyle = "#111111"; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

export function createFieldScene(host, controls) {
  host.style.setProperty("--field-heatmap", HEAT_COLOR);
  host.innerHTML = `<div class="field-stage" aria-busy="true"><p class="field-loading" role="status">지도를 불러오는 중…</p>
    <div class="field-body" hidden>
      <div class="field-maps">${PRIORS.map(figureMarkup).join("")}</div>
      <div class="field-footer">
        <div class="field-scale" aria-label="분산 색상 범위 0부터 12, 두 prior와 모든 시간에 공통"><span>분산</span><span>0</span><i aria-hidden="true"></i><span>${VARIANCE_LIMIT}</span><span class="field-scale-fixed">고정 범위</span></div>
        <span class="field-coords" aria-live="off"></span>
      </div>
      <div class="field-legend">
        <span><i class="field-conditional-key" aria-hidden="true"></i>조건부 속도</span><span><i class="field-marginal-key" aria-hidden="true"></i>평균 속도</span><span>굵기·진하기: posterior</span><span class="field-continuation-key">겹화살촉: 범위 밖</span>
        <span class="field-vector-scale"><i aria-hidden="true"></i>속도 1</span>
      </div>
      <span class="field-keyboard-status field-sr-only" role="status" aria-live="polite"></span>
    </div></div>`;
  const find = selector => host.querySelector(selector);
  const maps = new Map([...host.querySelectorAll("[data-map]")].map(node => [node.dataset.map, { node, canvas: node.querySelector("canvas") }]));
  let current, ready = false, hasContent = false, pendingPoint = null, hoverFrame = 0, announceKeyboard = false;

  function queuePoint(canvas, event) {
    if (!ready) return;
    const point = hitPoint(canvas, event, current.localIndex.axis.length);
    if (!point) return;
    pendingPoint = point;
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      const next = pendingPoint; pendingPoint = null;
      if (!ready || !next || (next.ix === current.point.ix && next.iy === current.point.iy)) return;
      announceKeyboard = false;
      controls.setPoint(next);
    });
  }

  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  for (const { canvas } of maps.values()) {
    let touchPointer = null;
    canvas.addEventListener("pointermove", event => {
      if (event.pointerType === "touch" && touchPointer !== event.pointerId) return;
      queuePoint(canvas, event);
    });
    canvas.addEventListener("pointerdown", event => {
      if (!ready) return;
      if (event.pointerType !== "mouse") {
        touchPointer = event.pointerId;
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
      }
      queuePoint(canvas, event);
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
      if (!ready || !moves[event.key]) return;
      event.preventDefault(); cancelAnimationFrame(hoverFrame); hoverFrame = 0; pendingPoint = null;
      const [dx, dy] = moves[event.key], clamp = value => Math.max(0, Math.min(current.localIndex.axis.length - 1, value));
      const next = { ix: clamp(current.point.ix + dx), iy: clamp(current.point.iy + dy) };
      if (next.ix === current.point.ix && next.iy === current.point.iy) return;
      announceKeyboard = true;
      controls.setPoint(next);
    });
  }

  function render(ctx) {
    current = ctx;
    const { localIndex: index, fieldFrame: frame, point } = ctx;
    ready = Boolean(index && frame && frame.time_index === ctx.timeIndex);
    find(".field-stage").setAttribute("aria-busy", String(!ready)); find(".field-loading").hidden = ready;
    find(".field-body").inert = !ready; find(".field-body").hidden = !ready && !hasContent;
    if (!ready) { find(".field-loading").textContent = ctx.error ? "지도를 불러오지 못했습니다." : "지도를 불러오는 중…"; return; }
    hasContent = true;
    const pointIndex = point.iy * index.axis.length + point.ix;
    const details = Object.fromEntries(PRIORS.map(prior => [prior, valuesAt(frame, index, pointIndex, prior)]));
    let rulerLength = 0;
    for (const [prior, { node, canvas }] of maps) {
      const plane = heatmap(canvas, index.axis, frame[prior].variance, { limit: VARIANCE_LIMIT, color: HEAT_COLOR });
      drawVelocities(plane, point, details[prior], index.axis);
      node.querySelector("[data-variance]").textContent = num(details[prior].variance);
      if (plane) rulerLength = plane.side * VECTOR_SCALE / (index.axis.at(-1) - index.axis[0]);
    }
    find(".field-vector-scale i").style.width = `${rulerLength}px`;
    const positionText = `x = (${num(index.axis[point.ix])}, ${num(index.axis[point.iy])})`;
    find(".field-coords").textContent = positionText;
    if (announceKeyboard) {
      find(".field-keyboard-status").textContent = `${positionText}. Gaussian 분산 ${num(details.gaussian.variance)}, GMM 분산 ${num(details.gmm.variance)}.`;
      announceKeyboard = false;
    }
  }
  return { render };
}
