import { COLORS, FONT_FAMILY, OVERLAP_STYLE } from "./theme.js?v=compact-analysis-1";
import { createCanvasSurface } from "./canvas-surface.js?v=compact-analysis-1";
import { makeVarianceTexture } from "./variance-texture.js?v=talk-focus-1";
import { createFieldGPU } from "./field-gpu.js?v=talk-focus-1";

const preparedFields = new WeakMap();
const preparedLRU = new Map();
const PREPARED_BUDGET = 64 * 1024 * 1024;
const PLAYBACK_TEXTURE_SIZE = 160;
let preparedBytes = 0;
const DEFAULT_CAMERA = { az: -.72, el: .7 };
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a || 1)); return t * t * (3 - 2 * t); };

// Display interpolation only. All thresholds and statistics are supplied from
// the original exported grid; tessellation never changes the analysis.
export function sampleGrid(values, n, u, v) {
  const x = clamp(u) * (n - 1), y = clamp(v) * (n - 1);
  const ix = Math.min(n - 2, Math.floor(x)), iy = Math.min(n - 2, Math.floor(y));
  const fx = x - ix, fy = y - iy, k = iy * n + ix;
  return (values[k] * (1 - fx) + values[k + 1] * fx) * (1 - fy)
    + (values[k + n] * (1 - fx) + values[k + n + 1] * fx) * fy;
}
function sampleWithGradient(values, n, u, v) {
  const x = clamp(u) * (n - 1), y = clamp(v) * (n - 1);
  const ix = Math.min(n - 2, Math.floor(x)), iy = Math.min(n - 2, Math.floor(y));
  const fx = x - ix, fy = y - iy, k = iy * n + ix;
  const a = values[k], b = values[k + 1], c = values[k + n], d = values[k + n + 1];
  return { value: (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy,
    gradient: Math.hypot((b - a) * (1 - fy) + (d - c) * fy, (c - a) * (1 - fx) + (d - b) * fx) * (n - 1) };
}

function mixColor(color, ink, amount) {
  for (let k = 0; k < 3; k++) color[k] += (ink[k] - color[k]) * amount;
}
function contourCoverage(sample, threshold, pixels, width = 1) {
  if (sample.gradient < 1e-12 || !Number.isFinite(threshold)) return 0;
  const distance = Math.abs(sample.value - threshold) * pixels / sample.gradient;
  return 1 - smooth(width / 2 - .5, width / 2 + .5, distance);
}

function makeTexture(spec) {
  if (spec.kind === "variance") return makeVarianceTexture(spec, sampleWithGradient);
  const size = spec.textureSize || 640, n = spec.axis.length;
  const texture = document.createElement("canvas"); texture.width = texture.height = size;
  const ctx = texture.getContext("2d"), pixels = ctx.createImageData(size, size);
  const white = rgb(COLORS.paper), end = rgb(spec.color || "#626d7c");
  const support = rgb(OVERLAP_STYLE.support), highV = rgb(OVERLAP_STYLE.variance), highE = rgb(OVERLAP_STYLE.error), overlap = rgb(OVERLAP_STYLE.overlap);
  const supportInk = rgb(OVERLAP_STYLE.supportOutline), varianceInk = rgb(OVERLAP_STYLE.varianceOutline), errorInk = rgb(OVERLAP_STYLE.errorOutline), overlapInk = rgb(OVERLAP_STYLE.overlapOutline), hatchInk = rgb(OVERLAP_STYLE.hatch);
  const analysis = spec.analysis, isOverlap = spec.kind === "overlap";
  const paintSize = Math.max(1, Math.round(spec.paintSize || size));
  const hatch = new Float32Array(isOverlap ? size * 2 : 0);
  if (isOverlap) for (let i = 0; i < hatch.length; i++) {
    const phase = i * paintSize / size / Math.SQRT2;
    const distance = Math.abs(phase - Math.round(phase / OVERLAP_STYLE.hatchSpacing) * OVERLAP_STYLE.hatchSpacing);
    hatch[i] = 1 - smooth(OVERLAP_STYLE.hatchWidth / 2 - .5, OVERLAP_STYLE.hatchWidth / 2 + .5, distance);
  }
  const stops = spec.kind === "variance" && spec.colorStops?.length >= 2
    ? spec.colorStops.map(([position, color]) => [position, rgb(color)]) : null;
  const contourColor = stops ? stops.at(-1)[1] : end;
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const u = (col + .5) / size, v = 1 - (row + .5) / size, offset = 4 * (row * size + col);
    const value = sampleWithGradient(spec.values, n, u, v);
    let color, alpha = 1;
    if (isOverlap) {
      const den = sampleWithGradient(spec.density, n, u, v), err = sampleWithGradient(spec.errors, n, u, v);
      // Distances use the same bilinear fields and thresholds as the fill.
      // Screen-sized antialiasing changes only the displayed boundary.
      const de = Math.max(1e-12, den.gradient * .55 / paintSize), ve = Math.max(1e-10, value.gradient * .55 / paintSize), ee = Math.max(1e-12, err.gradient * .55 / paintSize);
      alpha = smooth(analysis.densityCutoff - de, analysis.densityCutoff + de, den.value);
      const av = analysis.varianceCount ? smooth(analysis.varianceThreshold - ve, analysis.varianceThreshold + ve, value.value) : 0;
      const ae = analysis.errorCount ? smooth(analysis.errorThreshold - ee, analysis.errorThreshold + ee, err.value) : 0;
      color = support.map((c, k) => (1 - av) * (1 - ae) * c + av * (1 - ae) * highV[k] + (1 - av) * ae * highE[k] + av * ae * overlap[k]);
      const both = av * ae;
      mixColor(color, hatchInk, hatch[col + row] * OVERLAP_STYLE.hatchOpacity * both);
      const varianceEdge = analysis.varianceCount ? contourCoverage(value, analysis.varianceThreshold, paintSize, 1.1) : 0;
      const errorEdge = analysis.errorCount ? contourCoverage(err, analysis.errorThreshold, paintSize, 1.1) : 0;
      mixColor(color, varianceInk, varianceEdge * (1 - both));
      mixColor(color, errorInk, errorEdge * (1 - both));
      // Keep even very small intersections dark; neither a pale contour nor
      // a hatch line should erase an original overlap island.
      mixColor(color, overlapInk, Math.max(varianceEdge * ae, errorEdge * av) * Math.min(1, both * 2));
      mixColor(color, supportInk, contourCoverage(den, analysis.densityCutoff, paintSize, 1) * (1 - both));
    } else {
      const t = clamp(value.value / spec.limit);
      if (stops) {
        let segment = 0;
        while (segment < stops.length - 2 && t > stops[segment + 1][0]) segment++;
        const [a, low] = stops[segment], [b, high] = stops[segment + 1];
        const fraction = clamp((t - a) / (b - a));
        color = low.map((c, k) => c + (high[k] - c) * fraction);
      } else color = white.map((c, k) => c + (end[k] - c) * t);
      // Fine isolines turn the smooth heatmap into a readable topographic map.
      const interval = spec.limit / 6, level = Math.round(value.value / interval) * interval;
      const distance = Math.abs(value.value - level), edge = Math.max(.006, value.gradient / size * .65);
      const line = value.gradient > 1e-8 && level > 0 && level < spec.limit ? 1 - smooth(edge * .15, edge, distance) : 0;
      color = color.map((c, k) => c + (contourColor[k] - c) * line * .30);
    }
    pixels.data[offset] = color[0]; pixels.data[offset + 1] = color[1]; pixels.data[offset + 2] = color[2]; pixels.data[offset + 3] = Math.round(alpha * 255);
  }
  ctx.putImageData(pixels, 0, 0);
  return texture;
}

function makeFootprint(texture) {
  const canvas = document.createElement("canvas"); canvas.width = texture.width; canvas.height = texture.height;
  const ctx = canvas.getContext("2d"); ctx.drawImage(texture, 0, 0);
  ctx.globalCompositeOperation = "source-in"; ctx.fillStyle = "#e2e7ec";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function makeMesh(spec) {
  const n = 129, sourceN = spec.axis.length, lo = spec.axis[0], hi = spec.axis.at(-1), span = hi - lo;
  const heightScale = span * .58 / spec.limit;
  const vertices = new Float32Array(n * n * 8), heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = sampleGrid(spec.values, sourceN, i / (n - 1), j / (n - 1)) * heightScale;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, offset = k * 8, u = i / (n - 1), v = j / (n - 1);
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
    const dx = (heights[j * n + i1] - heights[j * n + i0]) / ((i1 - i0) * span / (n - 1));
    const dy = (heights[j1 * n + i] - heights[j0 * n + i]) / ((j1 - j0) * span / (n - 1));
    const length = Math.hypot(dx, dy, 1);
    vertices.set([(u - .5) * span, (v - .5) * span, heights[k], -dx / length, -dy / length, 1 / length, u, v], offset);
  }
  const indices = new Uint16Array((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    indices.set([a, b, d, a, d, c], k); k += 6;
  }
  return { vertices, indices };
}
function dropPrepared(data) {
  const entry = preparedLRU.get(data);
  if (!entry) return;
  preparedLRU.delete(data); preparedBytes -= entry.bytes;
  const styles = preparedFields.get(entry.key);
  if (styles?.get(entry.style) === data) styles.delete(entry.style);
}
function trimPrepared() {
  while (preparedBytes > PREPARED_BUDGET && preparedLRU.size > 1) dropPrepared(preparedLRU.keys().next().value);
}
function prepare(spec) {
  const key = spec.kind === "overlap" ? spec.analysis : spec.values;
  let styles = preparedFields.get(key);
  if (!styles) { styles = new Map(); preparedFields.set(key, styles); }
  const palette = spec.kind === "variance" && spec.colorStops ? spec.colorStops.map(stop => stop.join(":")).join(",") : "";
  // Quantize only the stroke display size, not the data or the color scale.
  // Limit retained sizes so repeatedly resizing a page cannot grow the cache.
  const paintSize = Math.max(8, Math.round((spec.paintSize || 640) / 8) * 8);
  const textureSize = spec.playing ? PLAYBACK_TEXTURE_SIZE : 0;
  const style = [spec.kind, spec.limit, spec.color, spec.colorScale || "linear", spec.analysis?.densityCutoff ?? "", palette, paintSize, textureSize].join("/");
  if (!styles.has(style)) {
    const texture = makeTexture({ ...spec, paintSize, textureSize });
    if (styles.size >= 3) dropPrepared(styles.values().next().value);
    const data = { texture, mesh: null, footprint: spec.kind === "overlap" ? makeFootprint(texture) : null };
    styles.set(style, data);
    const bytes = texture.width * texture.height * 4 * (data.footprint ? 2 : 1);
    preparedLRU.set(data, { key, style, bytes }); preparedBytes += bytes;
  }
  const data = styles.get(style);
  const entry = preparedLRU.get(data);
  preparedLRU.delete(data); preparedLRU.set(data, entry);
  if (spec.mode === "surface" && !data.mesh) {
    data.mesh = makeMesh(spec);
    const bytes = data.mesh.vertices.byteLength + data.mesh.indices.byteLength;
    entry.bytes += bytes; preparedBytes += bytes;
  }
  trimPrepared();
  return data;
}

export function spatialProjection(width, height, axis, limit, camera = DEFAULT_CAMERA) {
  const lo = axis[0], hi = axis.at(-1), mid = (lo + hi) / 2, span = hi - lo, zScale = span * .58 / limit;
  const ca = Math.cos(camera.az), sa = Math.sin(camera.az), se = Math.sin(camera.el), ce = Math.cos(camera.el);
  const raw = (x, y, z) => { x -= mid; y -= mid; const d = sa * x + ca * y, zz = z * zScale; return { x: ca * x - sa * y, y: -d * se - zz * ce, depth: -d * ce + zz * se }; };
  const corners = [];
  for (const x of [lo, hi]) for (const y of [lo, hi]) for (const z of [0, limit]) corners.push(raw(x, y, z));
  const minX = Math.min(...corners.map(p => p.x)), maxX = Math.max(...corners.map(p => p.x)), minY = Math.min(...corners.map(p => p.y)), maxY = Math.max(...corners.map(p => p.y));
  const pad = { left: width < 380 ? 43 : 49, right: 27, top: 26, bottom: 43 };
  const scale = Math.max(1, Math.min((width - pad.left - pad.right) / (maxX - minX), (height - pad.top - pad.bottom) / (maxY - minY)));
  const cx = pad.left + (width - pad.left - pad.right) / 2 - (minX + maxX) / 2 * scale;
  const cy = pad.top + (height - pad.top - pad.bottom) / 2 - (minY + maxY) / 2 * scale;
  const project = (x, y, z = 0) => { const p = raw(x, y, z); return { x: cx + p.x * scale, y: cy + p.y * scale, depth: p.depth }; };
  const sx = 2 * scale / width, sy = 2 * scale / height, depth = span * 3;
  const matrix = new Float32Array([
    ca * sx, sa * se * sy, sa * ce / depth, 0,
    -sa * sx, ca * se * sy, ca * ce / depth, 0,
    0, ce * sy, -se / depth, 0,
    2 * cx / width - 1, 1 - 2 * cy / height, 0, 1,
  ]);
  return { project, matrix, zScale, scale, lo, hi, mid, span, left: pad.left, top: pad.top, right: width - pad.right, bottom: height - pad.bottom, side: Math.min(width - pad.left - pad.right, height - pad.top - pad.bottom) };
}
export function flatProjection(width, height, axis) {
  const lo = axis[0], hi = axis.at(-1), span = hi - lo;
  const side = Math.max(1, Math.min(width - 59, height - 49));
  const left = 37 + (width - 59 - side) / 2, top = 18 + (height - 49 - side) / 2;
  return { left, top, side, right: left + side, bottom: top + side, lo, hi, span,
    project: (x, y) => ({ x: left + (x - lo) / span * side, y: top + side - (y - lo) / span * side, depth: 0 }) };
}

function shader(gl, type, source) {
  const result = gl.createShader(type); gl.shaderSource(result, source); gl.compileShader(result);
  if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(result));
  return result;
}
function createGL(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, depth: true, premultipliedAlpha: false });
  if (!gl) return null;
  const vertex = shader(gl, gl.VERTEX_SHADER, `
    attribute vec3 aPosition; attribute vec3 aNormal; attribute vec2 aUV;
    uniform mat4 uMatrix; varying mediump vec3 vNormal; varying mediump vec2 vUV;
    void main(){ gl_Position=uMatrix*vec4(aPosition,1.0); vNormal=aNormal; vUV=aUV; }`);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, `
    precision mediump float; varying mediump vec3 vNormal; varying mediump vec2 vUV;
    uniform sampler2D uTexture;
    void main(){ vec4 c=texture2D(uTexture,vUV); if(c.a<0.35)discard;
      vec3 n=normalize(vNormal); float diffuse=max(dot(n,normalize(vec3(-0.35,-0.45,0.82))),0.0);
      float lighting=0.81+0.19*diffuse;
      gl_FragColor=vec4(c.rgb*lighting,c.a); }`);
  const program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const vertexBuffer = gl.createBuffer(), indexBuffer = gl.createBuffer(), texture = gl.createTexture();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  for (const [name, size, offset] of [["aPosition", 3, 0], ["aNormal", 3, 12], ["aUV", 2, 24]]) {
    const location = gl.getAttribLocation(program, name); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, 32, offset);
  }
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(program, "uTexture"), 0);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);
  let uploaded;
  return { draw(data, matrix) {
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
    if (uploaded !== data) {
      gl.bufferData(gl.ARRAY_BUFFER, data.mesh.vertices, gl.STATIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.mesh.indices, gl.STATIC_DRAW);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data.texture); uploaded = data;
    }
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uMatrix"), false, matrix);
    gl.drawElements(gl.TRIANGLES, data.mesh.indices.length, gl.UNSIGNED_SHORT, 0);
  } };
}
function stroke(ctx, a, b, color, width = 1) {
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
function flatMapGuides(ctx, frame, variance = false) {
  const { project: P, lo, hi, left, top, side } = frame;
  ctx.save(); ctx.fillStyle = variance ? "#fbfdfc" : "#fbfcfd"; ctx.fillRect(left, top, side, side);
  for (let k = 1; k < 4; k++) {
    const q = lo + (hi - lo) * k / 4;
    const color = variance ? (k === 2 ? "#e0e8e3" : "#f0f3f1") : (k === 2 ? "#dce2e8" : "#edf0f3");
    const width = variance ? (k === 2 ? .7 : .6) : (k === 2 ? .9 : .7);
    stroke(ctx, P(q, lo), P(q, hi), color, width);
    stroke(ctx, P(lo, q), P(hi, q), color, width);
  }
  ctx.restore();
}
function mapFloorLayer(ctx, frame, footprint = null) {
  const { project: P, lo, hi } = frame;
  const corners = [[lo, lo], [hi, lo], [hi, hi], [lo, hi]].map(([x, y]) => P(x, y, 0));
  ctx.save(); ctx.beginPath(); corners.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
  ctx.fillStyle = "#fbfcfd"; ctx.fill(); ctx.strokeStyle = "#d8dfe6"; ctx.lineWidth = .8; ctx.stroke();
  // The footprint is only the same support alpha projected onto z=0.
  // It adds a coordinate reference, without extruding or enlarging the region.
  const origin = P(lo, hi, 0), across = P(hi, hi, 0), down = P(lo, lo, 0);
  if (footprint) {
    ctx.save();
    ctx.transform(across.x - origin.x, across.y - origin.y, down.x - origin.x, down.y - origin.y, origin.x, origin.y);
    ctx.drawImage(footprint, 0, 0, 1, 1); ctx.restore();
  }
  for (let k = 1; k < 4; k++) {
    const q = lo + (hi - lo) * k / 4, color = k === 2 ? "#d3dbe3" : "#e5eaf0";
    stroke(ctx, P(q, lo, 0), P(q, hi, 0), color, k === 2 ? .9 : .65);
    stroke(ctx, P(lo, q, 0), P(hi, q, 0), color, k === 2 ? .9 : .65);
  }
  ctx.restore();
}
function varianceMapGuides(ctx, frame) {
  const { project: P, lo, hi } = frame;
  ctx.save();
  for (let k = 1; k < 4; k++) {
    const q = lo + (hi - lo) * k / 4;
    const color = k === 2 ? "rgba(27, 70, 53, .18)" : "rgba(255, 255, 255, .45)";
    stroke(ctx, P(q, lo), P(q, hi), color, k === 2 ? .8 : .6);
    stroke(ctx, P(lo, q), P(hi, q), color, k === 2 ? .8 : .6);
  }
  ctx.restore();
}
function axes(ctx, frame, limit, regionMap = false) {
  const { project: P, lo, hi, mode, left, right, top, bottom } = frame;
  ctx.font = `500 14px ${FONT_FAMILY}`; ctx.fillStyle = COLORS.muted; ctx.textBaseline = "middle";
  const text = (s, p, dx = 0, dy = 0, align = "center") => { ctx.textAlign = align; ctx.fillText(s, p.x + dx, p.y + dy); };
  if (mode === "flat") {
    ctx.strokeStyle = COLORS.line; ctx.lineWidth = 1;
    if (regionMap) {
      ctx.beginPath(); ctx.moveTo(left, top); ctx.lineTo(left, bottom); ctx.lineTo(right, bottom); ctx.stroke();
    } else ctx.strokeRect(left, top, right - left, bottom - top);
    for (let k = 0; k <= 4; k++) {
      const q = lo + (hi - lo) * k / 4;
      text(String(q), P(q, lo), 0, 16); text(String(q), P(lo, q), -8, 0, "right");
    }
    text("x₁", P(hi, lo), 7, 1, "left"); text("x₂", P(lo, hi), 3, -10, "left");
    return;
  }
  const candidates = [[lo, lo], [lo, hi], [hi, lo], [hi, hi]].map(([x, y]) => ({ x, y, p: P(x, y, 0) }));
  const front = candidates.reduce((a, b) => a.p.y > b.p.y ? a : b), center = P((lo + hi) / 2, (lo + hi) / 2, 0);
  const edge = (a, b, name, values) => {
    stroke(ctx, P(...a, 0), P(...b, 0), "#8d9baa", 1);
    const mid = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0);
    const d = Math.hypot(mid.x - center.x, mid.y - center.y) || 1, dx = (mid.x - center.x) / d, dy = (mid.y - center.y) / d;
    for (const [value, x, y] of values) text(String(value), P(x, y, 0), dx * 14, dy * 14);
    text(name, mid, dx * 31, dy * 31);
  };
  edge([lo, front.y], [hi, front.y], "x₁", [lo, 0, hi].filter(q => q !== front.x).map(q => [q, q, front.y]));
  edge([front.x, lo], [front.x, hi], "x₂", [lo, 0, hi].map(q => [q, front.x, q]));
  const zCorner = candidates.reduce((a, b) => a.p.x < b.p.x ? a : b), a = P(zCorner.x, zCorner.y, 0), b = P(zCorner.x, zCorner.y, limit);
  stroke(ctx, a, b, "#8d9baa", 1);
  for (const q of [0, limit / 2, limit]) { const p = P(zCorner.x, zCorner.y, q); stroke(ctx, { x: p.x - 4, y: p.y }, p, "#8d9baa"); text(String(q), p, -7, q === 0 ? -9 : 0, "right"); }
  text("분산", b, -2, -16, "left");
}
function cursor(ctx, frame, spec) {
  if (!spec.point || !spec.values) return;
  const x = spec.axis[spec.point.ix], y = spec.axis[spec.point.iy], z = frame.mode === "surface" ? frame.heightAt(x, y) : 0;
  const p = frame.project(x, y, z);
  if (frame.mode === "surface") {
    const base = frame.project(x, y, 0);
    ctx.save(); ctx.setLineDash([3, 4]); stroke(ctx, base, p, "#536477", 1); ctx.restore();
  }
  ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2); ctx.strokeStyle = "#fff"; ctx.lineWidth = 5; ctx.stroke();
  ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 1.6; ctx.stroke();
}
function triangleHit(px, py, a, b, c) {
  const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(den) < 1e-9) return null;
  const u = ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / den;
  const v = ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / den;
  return u >= -.0001 && v >= -.0001 && u + v <= 1.0001 ? [u, v, 1 - u - v] : null;
}

export function createSpatialSurface(host, options = {}) {
  host.classList.add("spatial-surface");
  const back = document.createElement("canvas"), glCanvas = document.createElement("canvas"), softwareCanvas = document.createElement("canvas"), canvas = document.createElement("canvas");
  back.className = "surface-back"; glCanvas.className = "surface-gl"; softwareCanvas.className = "surface-software"; canvas.className = "surface-overlay";
  for (const layer of [back, glCanvas, softwareCanvas]) layer.setAttribute("aria-hidden", "true");
  canvas.tabIndex = 0; canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", options.label || "분포 비교 그래프");
  host.replaceChildren(back, glCanvas, softwareCanvas, canvas);
  let spec, frame, gpu, gpuTried = false, gpuData = null, gl, software, glTried = false, drag = null, dragging = false, suppressClick = false, pickVertices = null;
  let lastBaseKey = "", lastData, lastMode;
  glCanvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    gpu = null; gl = null; gpuTried = true; glTried = false;
    lastData = null; pickVertices = null;
    host.dataset.rendererNote = "WebGL context lost; using the Canvas fallback";
    options.onInvalidate?.();
  });
  glCanvas.addEventListener("webglcontextrestored", () => {
    gpu = null; gl = null; gpuTried = false; glTried = false;
    lastData = null; pickVertices = null;
    options.onInvalidate?.();
  });
  function resize(layer, width, height, dpr) {
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (layer.width !== w) layer.width = w; if (layer.height !== h) layer.height = h;
  }
  function render(next) {
    const renderStart = performance.now();
    spec = { limit: 12, mode: "flat", camera: DEFAULT_CAMERA, kind: "variance", ...next };
    const { width, height } = host.getBoundingClientRect(); if (width < 10 || height < 10) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), mode = spec.mode;
    host.dataset.view = mode;
    for (const layer of [back, glCanvas, softwareCanvas, canvas]) resize(layer, width, height, dpr);
    const ctx = canvas.getContext("2d"), bg = back.getContext("2d");
    for (const context of [ctx, bg]) { context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0); context.lineJoin = "round"; context.lineCap = "round"; }
    ctx.clearRect(0, 0, width, height);
    const projection = mode === "surface" ? spatialProjection(width, height, spec.axis, spec.limit, spec.camera) : flatProjection(width, height, spec.axis);
    frame = { ...projection, ctx, width, height, mode, playing: Boolean(spec.playing), heightAt: (x, y) => spec.values ? sampleGrid(spec.values, spec.axis.length, (x - projection.lo) / projection.span, (y - projection.lo) / projection.span) : 0 };
    const ready = spec.values && (spec.kind !== "overlap" || spec.analysis);
    if (!ready) {
      bg.clearRect(0, 0, width, height); glCanvas.hidden = true; softwareCanvas.hidden = true;
      ctx.font = `14px ${FONT_FAMILY}`; ctx.fillStyle = COLORS.muted; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(spec.loadingText || "불러오는 중…", width / 2, height / 2);
      lastData = null; pickVertices = null; return frame;
    }
    if (!gpuTried) {
      gpuTried = true;
      try {
        gpu = createFieldGPU(glCanvas);
        if (!gpu) host.dataset.rendererNote = "WebGL2 unavailable; using the Canvas fallback";
        else delete host.dataset.rendererNote;
      } catch (error) { host.dataset.rendererNote = error.message; }
    }
    if (!gpu && mode === "surface" && !glTried) {
      glTried = true;
      try { gl = createGL(glCanvas); } catch (error) { host.dataset.rendererNote = error.message; }
      if (!gl) software = createCanvasSurface(softwareCanvas);
    }
    host.dataset.renderer = gpu ? "webgl2-field" : mode === "surface" ? (gl ? "webgl" : "canvas-3d") : "canvas";
    glCanvas.hidden = !gpu && (mode !== "surface" || !gl);
    softwareCanvas.hidden = Boolean(gpu) || mode !== "surface" || Boolean(gl);
    let data;
    const prepareStart = performance.now();
    if (gpu) {
      if (!gpuData || gpuData.values !== spec.values || gpuData.density !== spec.density || gpuData.errors !== spec.errors || gpuData.analysis !== spec.analysis || gpuData.limit !== spec.limit || gpuData.axis !== spec.axis) {
        const sameGeometry = gpuData?.values === spec.values && gpuData.limit === spec.limit && gpuData.axis === spec.axis;
        gpuData = { values: spec.values, density: spec.density, errors: spec.errors, analysis: spec.analysis, limit: spec.limit, axis: spec.axis, mesh: sameGeometry ? gpuData.mesh : null };
      }
      data = gpuData;
    } else data = prepare({ ...spec, mode, paintSize: frame.side });
    host.dataset.textureSize = gpu ? "native" : String(data.texture.width);
    host.dataset.playing = String(Boolean(spec.playing));
    host.dataset.prepareMs = (performance.now() - prepareStart).toFixed(1);
    const palette = spec.colorStops?.map(stop => stop.join(":")).join(",") || "";
    const key = [width, height, dpr, mode, spec.kind, spec.limit, spec.color, spec.colorScale || "linear", palette, spec.camera.az, spec.camera.el].join("/");
    if (data !== lastData || key !== lastBaseKey || mode !== lastMode) {
      bg.clearRect(0, 0, width, height);
      if (gpu) {
        if (mode === "surface") mapFloorLayer(bg, frame);
        else if (spec.kind === "overlap" || spec.analysis) flatMapGuides(bg, frame, spec.kind === "variance");
        else { bg.fillStyle = COLORS.paper; bg.fillRect(frame.left, frame.top, frame.side, frame.side); }
        try {
          if (!gpu.draw(spec, frame)) throw new Error("The GPU context is unavailable");
        } catch (error) {
          // An unavailable/lost GPU never prevents reading the experiment.
          // The CPU path keeps full paused quality and the same analysis.
          host.dataset.rendererNote = error.message; gpu = null; lastData = null;
          return render(next);
        }
      } else if (mode === "surface") {
        mapFloorLayer(bg, frame, data.footprint);
        if (gl) gl.draw(data, projection.matrix); else software.draw(data, frame);
      } else {
        if (spec.kind === "overlap" || spec.analysis) flatMapGuides(bg, frame, spec.kind === "variance");
        else { bg.fillStyle = COLORS.paper; bg.fillRect(frame.left, frame.top, frame.side, frame.side); }
        bg.imageSmoothingEnabled = true; bg.imageSmoothingQuality = spec.playing ? "low" : "high";
        bg.drawImage(data.texture, frame.left, frame.top, frame.side, frame.side);
        if (spec.kind === "variance" && !spec.analysis) varianceMapGuides(bg, frame);
      }
      pickVertices = null;
      lastData = data; lastBaseKey = key; lastMode = mode;
    }
    if (gpu && mode === "flat" && spec.kind === "variance" && !spec.analysis) varianceMapGuides(ctx, frame);
    axes(ctx, frame, spec.limit, true); cursor(ctx, frame, spec);
    host.dataset.renderMs = (performance.now() - renderStart).toFixed(1);
    return frame;
  }

  function hitPoint(event) {
    if (!frame || !spec?.values || (spec.kind === "overlap" && !spec.analysis) || dragging) return null;
    const rect = canvas.getBoundingClientRect(), px = event.clientX - rect.left, py = event.clientY - rect.top, n = spec.axis.length;
    if (frame.mode === "flat") {
      if (px < frame.left || px > frame.right || py < frame.top || py > frame.bottom) return null;
      return { ix: Math.round((px - frame.left) / frame.side * (n - 1)), iy: Math.round((frame.bottom - py) / frame.side * (n - 1)) };
    }
    if (!lastData) return null;
    // GPU frames use the same 129² grid, displaced in the vertex shader.
    // Materialize its CPU geometry only when a user actually picks the surface.
    if (!lastData.mesh) lastData.mesh = makeMesh(spec);
    const mesh = lastData.mesh;
    // Intersect the same refined triangles that WebGL draws. Triangulating
    // only the native grid gives different heights inside each bilinear cell.
    if (!pickVertices) pickVertices = Array.from({ length: mesh.vertices.length / 8 }, (_, i) => {
      const offset = i * 8, worldX = mesh.vertices[offset] + frame.mid, worldY = mesh.vertices[offset + 1] + frame.mid;
      return { ...frame.project(worldX, worldY, mesh.vertices[offset + 2] / frame.zScale), worldX, worldY };
    });
    let best = null, depth = -Infinity;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const a = pickVertices[mesh.indices[i]], b = pickVertices[mesh.indices[i + 1]], c = pickVertices[mesh.indices[i + 2]];
      if (px < Math.min(a.x, b.x, c.x) || px > Math.max(a.x, b.x, c.x) || py < Math.min(a.y, b.y, c.y) || py > Math.max(a.y, b.y, c.y)) continue;
      const weights = triangleHit(px, py, a, b, c); if (!weights) continue;
      const [u, v, w] = weights, z = u * a.depth + v * b.depth + w * c.depth; if (z < depth) continue;
      const worldX = u * a.worldX + v * b.worldX + w * c.worldX, worldY = u * a.worldY + v * b.worldY + w * c.worldY;
      const ix = clamp(Math.round((worldX - frame.lo) / frame.span * (n - 1)), 0, n - 1);
      const iy = clamp(Math.round((worldY - frame.lo) / frame.span * (n - 1)), 0, n - 1);
      if (spec.kind === "overlap" && !spec.analysis.support[iy * n + ix]) continue;
      depth = z; best = { ix, iy };
    }
    return best;
  }
  canvas.addEventListener("pointerdown", event => {
    if (frame?.mode !== "surface" || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, camera: { ...spec.camera } }; suppressClick = false;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!dragging && Math.hypot(dx, dy) < 4) return;
    dragging = true; suppressClick = true; host.classList.add("is-rotating");
    options.onCamera?.({ az: drag.camera.az + dx * .008, el: clamp(drag.camera.el + dy * .006, .25, 1.35) });
  });
  const release = event => {
    if (drag?.id !== event.pointerId) return;
    drag = null; dragging = false; host.classList.remove("is-rotating");
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(name, release);
  canvas.addEventListener("click", event => { if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); suppressClick = false; } }, true);
  return { canvas, render, hitPoint, get dragging() { return dragging; }, get mode() { return frame?.mode || "flat"; } };
}
