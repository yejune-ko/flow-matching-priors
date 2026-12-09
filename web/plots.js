import { COLORS } from "./theme.js?v=surface-context-1";
const { gaussian: GRAPHITE, gmm: OLIVE, ink: INK, paper: PAPER } = COLORS;
const MONO = '"SFMono-Regular", Consolas, monospace';
const contoursByField = new WeakMap();
const rastersByField = new WeakMap();

function surface(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 8 || height < 8) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(width * dpr), h = Math.round(height * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = `${width < 250 ? 11 : 13}px ${MONO}`;
  ctx.textBaseline = "middle";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  return { ctx, width, height };
}

// 두 축에서 한 단위의 길이를 같게 유지한다. 지도 클릭도 같은 영역을 사용한다.
function planeBounds(width, height) {
  const gutter = width < 235 ? 24 : 31;
  const rightMargin = 18, topMargin = 12, bottomMargin = 24;
  const side = Math.max(1, Math.min(width - gutter - rightMargin, height - topMargin - bottomMargin));
  const left = gutter + (width - gutter - rightMargin - side) / 2;
  const top = topMargin + (height - topMargin - bottomMargin - side) / 2;
  return { left, top, right: left + side, bottom: top + side, side };
}

function plane(canvas, min, max) {
  const s = surface(canvas);
  if (!s) return null;
  const b = planeBounds(s.width, s.height);
  return { ...s, ...b, min, max,
    x: v => b.left + b.side * (v - min) / (max - min),
    y: v => b.bottom - b.side * (v - min) / (max - min)
  };
}

function numberText(v) {
  if (Math.abs(v) < 1e-12) return "0";
  const t = Math.abs(v) < .001 ? v.toExponential(0) : Number(v.toPrecision(3)).toString();
  return t.replaceAll("-", "−");
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function clipPlane(p) {
  p.ctx.beginPath(); p.ctx.rect(p.left, p.top, p.side, p.side); p.ctx.clip();
}

function axisLayer(p, grid = false, names = ["x", "y"]) {
  const { ctx, left, top, right, bottom, side, min, max, x, y } = p;
  const count = side < 145 ? 2 : 4;
  ctx.save();
  ctx.fillStyle = "#52606d";
  for (let k = 0; k <= count; k++) {
    const value = min + k * (max - min) / count;
    if (grid && k && k < count) {
      ctx.strokeStyle = Math.abs(value) < 1e-10 ? "#bdc5cd" : "#e8ebf0";
      ctx.lineWidth = Math.abs(value) < 1e-10 ? .9 : .65;
      ctx.setLineDash(Math.abs(value) < 1e-10 ? [3, 3] : []);
      line(ctx, x(value), top, x(value), bottom);
      line(ctx, left, y(value), right, y(value));
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = "#aab4bf"; ctx.lineWidth = .75;
    line(ctx, x(value), bottom, x(value), bottom + 3);
    line(ctx, left - 3, y(value), left, y(value));
    ctx.textAlign = "center"; ctx.fillText(numberText(value), x(value), bottom + 12);
    ctx.textAlign = "right"; ctx.fillText(numberText(value), left - 6, y(value));
  }
  ctx.strokeStyle = "#d6dbe1"; ctx.lineWidth = .8;
  ctx.strokeRect(left, top, side, side);
  ctx.font = `italic 13px Georgia, serif`; ctx.fillStyle = "#52606d";
  ctx.textAlign = "left"; ctx.fillText(names[0], right + 6, bottom + 1);
  ctx.textAlign = "left"; ctx.fillText(names[1], left + 2, top - 7);
  ctx.restore();
}

// Marching squares의 인접 선분을 연결해 끊기지 않는 등고선을 만든다.
function isoLines(values, n, level) {
  let byLevel = contoursByField.get(values);
  if (!byLevel) { byLevel = new Map(); contoursByField.set(values, byLevel); }
  if (byLevel.has(level)) return byLevel.get(level);
  const cut = Math.max(...values) * level;
  const nodes = new Map();
  function node(key, i, next) {
    if (!nodes.has(key)) {
      const u = (cut - values[i]) / (values[next] - values[i]);
      nodes.set(key, { x: i % n + (next === i + 1 ? u : 0),
        y: Math.floor(i / n) + (next === i + n ? u : 0), neighbors: [] });
    }
    return nodes.get(key);
  }
  function connect(a, b) { a.neighbors.push(b); b.neighbors.push(a); }
  for (let iy = 0; iy < n - 1; iy++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const i = iy * n + ix;
      const a = values[i] - cut, b = values[i + 1] - cut;
      const c = values[i + n + 1] - cut, d = values[i + n] - cut;
      const hits = [];
      if ((a >= 0) !== (b >= 0)) hits.push(node(i * 2, i, i + 1));
      if ((b >= 0) !== (c >= 0)) hits.push(node((i + 1) * 2 + 1, i + 1, i + n + 1));
      if ((c >= 0) !== (d >= 0)) hits.push(node((i + n) * 2, i + n, i + n + 1));
      if ((d >= 0) !== (a >= 0)) hits.push(node(i * 2 + 1, i, i + n));
      if (hits.length === 2) connect(hits[0], hits[1]);
      if (hits.length === 4) {
        if (a * c - b * d >= 0) { connect(hits[0], hits[1]); connect(hits[2], hits[3]); }
        else { connect(hits[0], hits[3]); connect(hits[1], hits[2]); }
      }
    }
  }
  const routes = [];
  function walk(start) {
    if (start.used) return;
    const path = [];
    let here = start, prev;
    while (here && !here.used) {
      here.used = true; path.push([here.x / (n - 1), here.y / (n - 1)]);
      const next = here.neighbors.find(v => v !== prev);
      prev = here; here = next;
    }
    if (here === start) path.push(path[0]);
    routes.push(path);
  }
  for (const v of nodes.values()) if (v.neighbors.length === 1) walk(v);
  for (const v of nodes.values()) walk(v);
  byLevel.set(level, routes);
  return routes;
}

function drawContour(p, n, spec, halo = false) {
  if (!spec.values) return;
  const lines = isoLines(spec.values, n, spec.level ?? .1);
  const ctx = p.ctx;
  ctx.save();
  ctx.beginPath();
  for (const route of lines) {
    for (let i = 0; i < route.length; i++) {
      const xx = p.left + route[i][0] * p.side, yy = p.bottom - route[i][1] * p.side;
      if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    }
  }
  const w = spec.width ?? 1.25;
  ctx.setLineDash(spec.dashed ? [4, 3] : []);
  if (halo) { ctx.lineWidth = w + 1.6; ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.stroke(); }
  ctx.globalAlpha = spec.opacity ?? 1;
  ctx.lineWidth = w; ctx.strokeStyle = spec.color || INK; ctx.stroke();
  ctx.restore();
}

export function scatter(canvas, axis, samples, t, color = GRAPHITE, options = {}) {
  const p = plane(canvas, axis[0], axis.at(-1));
  if (!p) return;
  const { ctx, side, x, y } = p;
  ctx.fillStyle = PAPER; ctx.fillRect(p.left, p.top, side, side);
  axisLayer(p, true);
  ctx.save(); clipPlane(p);
  if (options.density) {
    for (const level of options.levels || [.1, .45, .75]) {
      drawContour(p, axis.length, { values: options.density, level, color, opacity: .34, width: .85 });
    }
  }
  ctx.fillStyle = color;
  ctx.globalAlpha = .72;
  const r = Math.max(1.35, Math.min(2.15, side / 135));
  for (let i = 0; i < samples.x0.length; i++) {
    const a = samples.x0[i], b = samples.x1[i];
    ctx.beginPath();
    ctx.arc(x(a[0] + (b[0] - a[0]) * t), y(a[1] + (b[1] - a[1]) * t), r, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}

function rgb(color) {
  let s = color.replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s)) s = [...s].map(c => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(s)) throw new Error("Plot palettes require a hex color");
  return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16));
}

// 각 격자점의 색은 공통 scale을 사용한다. 저장된 값은 clipping하지 않는다.
function raster(values, n, limit, diverging, color) {
  let byPalette = rastersByField.get(values);
  if (!byPalette) { byPalette = new Map(); rastersByField.set(values, byPalette); }
  const key = [limit, diverging, color].join("/");
  if (byPalette.has(key)) return byPalette.get(key);
  const surface = document.createElement("canvas"); surface.width = surface.height = n;
  const ctx = surface.getContext("2d"), image = ctx.createImageData(n, n);
  const light = rgb(PAPER), negative = rgb(GRAPHITE), positive = rgb(diverging ? OLIVE : color);
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const v = values[iy * n + ix], offset = 4 * ((n - 1 - iy) * n + ix);
      const u = Math.min(1, Math.abs(v) / (limit || 1)), end = diverging && v < 0 ? negative : positive;
      for (let c = 0; c < 3; c++) image.data[offset + c] = light[c] + u * (end[c] - light[c]);
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0); byPalette.set(key, surface);
  return surface;
}

function arrow(ctx, x0, y0, x1, y1, color, width) {
  const dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy);
  if (length < 1) return;
  const head = Math.min(3 + width, length * .36);
  const ax = dx / length * head, ay = dy / length * head;
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
  ctx.moveTo(x1 - ax - ay * .45, y1 - ay + ax * .45); ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - ax + ay * .45, y1 - ay - ax * .45); ctx.stroke();
}

function cursor(p, x, y) {
  const { ctx } = p;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, 4.4, 0, 2 * Math.PI);
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 4.4; ctx.stroke();
  ctx.strokeStyle = "#18232d"; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = "#18232d"; ctx.beginPath(); ctx.arc(x, y, 1.25, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function heatmap(canvas, axis, values, options = {}) {
  const p = plane(canvas, axis[0], axis.at(-1));
  if (!p) return;
  const { limit = 1, diverging = false, color = GRAPHITE, contours = [], vectors, point } = options;
  const n = axis.length, ctx = p.ctx;
  ctx.save(); clipPlane(p);
  const map = raster(values, n, limit, diverging, color);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(map, .5, .5, n - 1, n - 1, p.left, p.top, p.side, p.side);
  for (const contour of contours) drawContour(p, n, contour, true);
  if (vectors) {
    const stride = Math.max(4, Math.round(n / 8)), offset = Math.floor(stride / 2);
    ctx.globalAlpha = .7;
    for (let iy = offset; iy < n; iy += stride) {
      for (let ix = offset; ix < n; ix += stride) {
        const i = 2 * (iy * n + ix), x = axis[ix], y = axis[iy];
        arrow(ctx, p.x(x), p.y(y), p.x(x + vectors[i] * .14), p.y(y + vectors[i + 1] * .14), INK, 1);
      }
    }
  }
  ctx.restore();
  axisLayer(p);
  if (point) cursor(p, p.x(axis[point.ix]), p.y(axis[point.iy]));
  return p;
}

export function hitPoint(canvas, event, n) {
  const box = canvas.getBoundingClientRect(), p = planeBounds(box.width, box.height);
  const x = event.clientX - box.left, y = event.clientY - box.top;
  if (x < p.left || x > p.right || y < p.top || y > p.bottom) return null;
  return { ix: Math.round((x - p.left) / p.side * (n - 1)), iy: Math.round((p.bottom - y) / p.side * (n - 1)) };
}

export function pairVectors(canvas, pairs, { mean, limit = 1, color = GRAPHITE } = {}) {
  const bound = niceTop(limit > 0 ? 1.04 * limit : 1);
  const p = plane(canvas, -bound, bound);
  if (!p) return;
  const { ctx, x, y } = p;
  ctx.fillStyle = PAPER; ctx.fillRect(p.left, p.top, p.side, p.side);
  axisLayer(p, true, ["uₓ", "uᵧ"]);
  ctx.save(); clipPlane(p);
  for (const pair of [...pairs].sort((a, b) => a.weight - b.weight)) {
    if (pair.weight <= 0) continue;
    const [vx, vy] = pair.velocity, weight = Math.min(1, pair.weight);
    ctx.globalAlpha = .17 + .78 * Math.sqrt(weight);
    arrow(ctx, x(0), y(0), x(vx), y(vy), pair.color || color, 1.05 + 2 * weight);
    if (pair.label && weight > .06) {
      ctx.fillStyle = pair.color || color; ctx.textAlign = vx > 0 ? "right" : "left";
      ctx.fillText(pair.label, x(vx), y(vy) + (vy > 0 ? 9 : -8));
    }
  }
  ctx.globalAlpha = 1;
  if (mean) {
    arrow(ctx, x(0), y(0), x(mean[0]), y(mean[1]), "#ffffff", 4.5);
    arrow(ctx, x(0), y(0), x(mean[0]), y(mean[1]), INK, 2.1);
  }
  ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x(0), y(0), 2.4, 0, 2 * Math.PI); ctx.fill();
  ctx.restore();
}

function niceTop(value) {
  if (value <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  const scaled = value / unit;
  const next = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(k => k >= scaled);
  return (next || 10) * unit;
}

export function lineChart(canvas, options) {
  const s = surface(canvas);
  if (!s) return;
  const { x: xs, series, xLabel, yLabel, selected, reference, formatY = numberText } = options;
  const { ctx, width, height } = s;
  const finite = series.flatMap(row => row.values.filter(Number.isFinite));
  if (Number.isFinite(reference)) finite.push(reference);
  const [yMin, yMax] = options.yDomain || [Math.min(0, ...finite), niceTop(Math.max(0, ...finite))];
  const xMin = xs[0], xMax = xs.at(-1);
  const left = Math.max(37, ctx.measureText(formatY(yMax)).width + 11);
  const right = width - 13, top = yLabel ? 27 : 12, bottom = height - (xLabel ? 36 : 23);
  const x = v => left + (right - left) * (v - xMin) / (xMax - xMin || 1);
  const y = v => bottom - (bottom - top) * (v - yMin) / (yMax - yMin || 1);
  ctx.save(); ctx.fillStyle = "#52606d";
  for (let i = 0; i <= 4; i++) {
    const v = yMin + (yMax - yMin) * i / 4;
    ctx.strokeStyle = "#e3e6da"; ctx.lineWidth = .75;
    line(ctx, left, y(v), right, y(v));
    ctx.textAlign = "right"; ctx.fillText(formatY(v), left - 6, y(v));
    const t = xMin + (xMax - xMin) * i / 4;
    ctx.textAlign = "center"; ctx.fillText(numberText(t), x(t), bottom + 12);
  }
  if (yLabel) { ctx.textAlign = "left"; ctx.fillText(yLabel, left, 10); }
  if (xLabel) { ctx.textAlign = "right"; ctx.fillText(xLabel, right, height - 5); }
  if (Number.isFinite(reference)) {
    ctx.strokeStyle = "#818577"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
    line(ctx, left, y(reference), right, y(reference)); ctx.setLineDash([]);
  }
  if (Number.isFinite(selected) && selected >= xMin && selected <= xMax) {
    ctx.strokeStyle = "#939888"; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    line(ctx, x(selected), top, x(selected), bottom); ctx.setLineDash([]);
  }
  for (const row of series) {
    ctx.beginPath(); ctx.strokeStyle = row.color || GRAPHITE; ctx.lineWidth = 2.2;
    ctx.setLineDash(row.dashed ? [5, 3] : []);
    let connected = false;
    row.values.forEach((v, i) => {
      if (!Number.isFinite(v)) { connected = false; return; }
      if (connected) ctx.lineTo(x(xs[i]), y(v)); else ctx.moveTo(x(xs[i]), y(v));
      connected = true;
    });
    ctx.stroke(); ctx.setLineDash([]);
    const i = xs.findIndex(t => Math.abs(t - selected) < 1e-7);
    if (i >= 0 && Number.isFinite(row.values[i])) {
      ctx.fillStyle = row.color || GRAPHITE; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(x(xs[i]), y(row.values[i]), 3.6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
  }
  ctx.restore();
}
