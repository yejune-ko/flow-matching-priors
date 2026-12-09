import { COLORS, OVERLAP_STYLE } from "./theme.js?v=asymmetric-targets-1";

const MAX_STOPS = 16;
const GRID_SIZE = 129;
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

// Nearest-filtered R32F texels preserve the original scalar fields. Bilinear
// values and derivatives are evaluated explicitly, as in the CPU renderer.
const SAMPLING = `
uniform highp sampler2D uVarianceField;
uniform highp sampler2D uDensityField;
uniform highp sampler2D uErrorField;
uniform int uGridSize;
struct FieldSample { float value; float gradient; };
vec4 fieldCorners(highp sampler2D source, vec2 uv, out vec2 f) {
  vec2 p = clamp(uv, vec2(0.0), vec2(1.0)) * float(uGridSize - 1);
  ivec2 cell = min(ivec2(floor(p)), ivec2(uGridSize - 2));
  f = p - vec2(cell);
  return vec4(texelFetch(source, cell, 0).r,
    texelFetch(source, cell + ivec2(1, 0), 0).r,
    texelFetch(source, cell + ivec2(0, 1), 0).r,
    texelFetch(source, cell + ivec2(1, 1), 0).r);
}
float fieldValue(highp sampler2D source, vec2 uv) {
  vec2 f; vec4 c = fieldCorners(source, uv, f);
  return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
}
FieldSample sampleField(highp sampler2D source, vec2 uv) {
  vec2 f; vec4 c = fieldCorners(source, uv, f);
  float value = mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
  vec2 derivative = vec2(mix(c.y - c.x, c.w - c.z, f.y), mix(c.z - c.x, c.w - c.y, f.x));
  return FieldSample(value, length(derivative) * float(uGridSize - 1));
}`;

const VERTEX = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 aUV;
uniform bool uSurface;
uniform int uPass;
uniform mat4 uMatrix;
uniform vec4 uFlatRect;
uniform float uSpan;
uniform float uZScale;
out vec2 vUV;
out vec3 vNormal;
${SAMPLING}
void main() {
  vUV = aUV;
  vNormal = vec3(0.0, 0.0, 1.0);
  if (!uSurface) {
    gl_Position = vec4(uFlatRect.xy + aUV * uFlatRect.zw, 0.0, 1.0);
    return;
  }
  float height = 0.0;
  if (uPass == 0) {
    height = fieldValue(uVarianceField, aUV) * uZScale;
    float stepSize = 1.0 / 128.0;
    float x0 = max(0.0, aUV.x - stepSize), x1 = min(1.0, aUV.x + stepSize);
    float y0 = max(0.0, aUV.y - stepSize), y1 = min(1.0, aUV.y + stepSize);
    float dx = (fieldValue(uVarianceField, vec2(x1, aUV.y)) - fieldValue(uVarianceField, vec2(x0, aUV.y))) * uZScale / ((x1 - x0) * uSpan);
    float dy = (fieldValue(uVarianceField, vec2(aUV.x, y1)) - fieldValue(uVarianceField, vec2(aUV.x, y0))) * uZScale / ((y1 - y0) * uSpan);
    vNormal = normalize(vec3(-dx, -dy, 1.0));
  }
  gl_Position = uMatrix * vec4((aUV - 0.5) * uSpan, height, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
in vec3 vNormal;
out vec4 outColor;
uniform bool uSurface;
uniform int uPass;
uniform int uKind;
uniform bool uSqrtColor;
uniform float uLimit;
uniform float uPaintSize;
uniform float uDpr;
uniform vec2 uRange;
uniform int uStopCount;
uniform float uStopPositions[${MAX_STOPS}];
uniform vec3 uStopColors[${MAX_STOPS}];
uniform vec3 uSupport;
uniform vec3 uHighVariance;
uniform vec3 uHighError;
uniform vec3 uOverlap;
uniform vec3 uSupportInk;
uniform vec3 uVarianceInk;
uniform vec3 uErrorInk;
uniform vec3 uOverlapInk;
uniform vec3 uHatchInk;
uniform vec3 uHatch;
uniform float uDensityCutoff;
uniform float uVarianceThreshold;
uniform float uErrorThreshold;
uniform bool uHasVariance;
uniform bool uHasError;
${SAMPLING}
float smoothRange(float low, float high, float value) {
  float span = high - low;
  // A sub-ULP antialiasing interval can collapse in Float32 on a locally
  // flat field. Preserve the limiting step, rather than widening it to 1.
  if (span == 0.0) return value < low ? 0.0 : value > high ? 1.0 : 0.5;
  float t = clamp((value - low) / span, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
float contourCoverage(FieldSample value, float threshold, float width) {
  if (value.gradient < 1e-12) return 0.0;
  float distance = abs(value.value - threshold) * uPaintSize / value.gradient;
  return 1.0 - smoothRange(width * 0.5 - 0.5, width * 0.5 + 0.5, distance);
}
vec3 varianceColor(FieldSample value) {
  float t = clamp(value.value / uLimit, 0.0, 1.0);
  if (uSqrtColor) t = sqrt(t);
  int segment = 0;
  for (int i = 1; i < ${MAX_STOPS - 1}; i++) {
    if (i < uStopCount - 1 && t > uStopPositions[i]) segment = i;
  }
  float fraction = clamp((t - uStopPositions[segment]) / (uStopPositions[segment + 1] - uStopPositions[segment]), 0.0, 1.0);
  vec3 color = mix(uStopColors[segment], uStopColors[segment + 1], fraction);
  if (value.gradient > 1e-10) for (int i = 1; i <= 5; i++) {
    float level = uLimit * float(i) / 6.0;
    if (!(uRange.x < level && level < uRange.y)) continue;
    float distance = abs(value.value - level) * uPaintSize / value.gradient;
    float coverage = 1.0 - smoothRange(0.05, 0.95, distance);
    bool light = i >= (uSqrtColor ? 2 : 3);
    vec3 ink = light ? vec3(216.0, 237.0, 226.0) / 255.0 : vec3(40.0, 99.0, 78.0) / 255.0;
    color = mix(color, ink, coverage * (light ? 0.55 : 0.42));
  }
  return color;
}
vec3 footprintColor() {
  vec3 color = vec3(226.0, 231.0, 236.0) / 255.0;
  // The same ground grid remains visible through the footprint. Derivatives
  // convert line widths to CSS pixels, including a rotated floor plane.
  vec2 derivative = vec2(length(vec2(dFdx(vUV.x), dFdy(vUV.x))), length(vec2(dFdx(vUV.y), dFdy(vUV.y))));
  for (int i = 1; i < 4; i++) {
    float q = float(i) / 4.0, width = i == 2 ? 0.9 : 0.65;
    vec2 distance = abs(vUV - q) / max(derivative, vec2(1e-12)) / uDpr;
    float coverage = 1.0 - smoothRange(width * 0.5 - 0.5 / uDpr, width * 0.5 + 0.5 / uDpr, min(distance.x, distance.y));
    vec3 ink = i == 2 ? vec3(211.0, 219.0, 227.0) / 255.0 : vec3(229.0, 234.0, 240.0) / 255.0;
    color = mix(color, ink, coverage);
  }
  return color;
}
void main() {
  float alpha = 1.0;
  vec3 color;
  if (uKind == 1) {
    FieldSample den = sampleField(uDensityField, vUV);
    float de = max(1e-12, den.gradient * 0.55 / uPaintSize);
    alpha = smoothRange(uDensityCutoff - de, uDensityCutoff + de, den.value);
    if (alpha <= 0.0) discard;
    if (uPass == 1) {
      color = footprintColor();
      outColor = vec4(color * alpha, alpha);
      return;
    }
    FieldSample value = sampleField(uVarianceField, vUV), err = sampleField(uErrorField, vUV);
    float ve = max(1e-10, value.gradient * 0.55 / uPaintSize), ee = max(1e-12, err.gradient * 0.55 / uPaintSize);
    float av = uHasVariance ? smoothRange(uVarianceThreshold - ve, uVarianceThreshold + ve, value.value) : 0.0;
    float ae = uHasError ? smoothRange(uErrorThreshold - ee, uErrorThreshold + ee, err.value) : 0.0;
    float both = av * ae;
    color = (1.0 - av) * (1.0 - ae) * uSupport + av * (1.0 - ae) * uHighVariance + (1.0 - av) * ae * uHighError + both * uOverlap;
    float phase = (vUV.x + 1.0 - vUV.y - 1.0 / 640.0) * uPaintSize / sqrt(2.0);
    float distance = abs(phase - floor(phase / uHatch.x + 0.5) * uHatch.x);
    float hatch = 1.0 - smoothRange(uHatch.y * 0.5 - 0.5, uHatch.y * 0.5 + 0.5, distance);
    color = mix(color, uHatchInk, hatch * uHatch.z * both);
    float varianceEdge = uHasVariance ? contourCoverage(value, uVarianceThreshold, 1.1) : 0.0;
    float errorEdge = uHasError ? contourCoverage(err, uErrorThreshold, 1.1) : 0.0;
    color = mix(color, uVarianceInk, varianceEdge * (1.0 - both));
    color = mix(color, uErrorInk, errorEdge * (1.0 - both));
    color = mix(color, uOverlapInk, max(varianceEdge * ae, errorEdge * av) * min(1.0, both * 2.0));
    color = mix(color, uSupportInk, contourCoverage(den, uDensityCutoff, 1.0) * (1.0 - both));
  } else {
    color = varianceColor(sampleField(uVarianceField, vUV));
    if (uKind == 2) {
      FieldSample den = sampleField(uDensityField, vUV);
      float de = max(1e-12, den.gradient * 0.55 / uPaintSize);
      alpha = smoothRange(uDensityCutoff - de, uDensityCutoff + de, den.value);
      if (alpha <= 0.0) discard;
      color = mix(color, uSupportInk, contourCoverage(den, uDensityCutoff, 1.0) * 0.75);
    }
  }
  if (uSurface) {
    if (alpha < 0.35) discard;
    float diffuse = max(dot(normalize(vNormal), normalize(vec3(-0.35, -0.45, 0.82))), 0.0);
    color *= 0.81 + 0.19 * diffuse;
  }
  outColor = vec4(color * alpha, alpha);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source); gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader); gl.deleteShader(shader);
    throw new Error(message || "Field shader compilation failed");
  }
  return shader;
}

function geometry(gl, n) {
  const vertices = new Float32Array(n * n * 2), indices = new Uint16Array((n - 1) ** 2 * 6);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = 2 * (y * n + x); vertices[k] = x / (n - 1); vertices[k + 1] = y / (n - 1);
  }
  for (let y = 0, k = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const a = y * n + x, b = a + 1, c = a + n, d = c + 1;
    indices.set([a, b, d, a, d, c], k); k += 6;
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vertexBuffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  const indexBuffer = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  return { vao, count: indices.length };
}

export function createFieldGPU(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, depth: true, premultipliedAlpha: true });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX), fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "Field shader link failed");
  gl.deleteShader(vertex); gl.deleteShader(fragment);
  const uniform = name => gl.getUniformLocation(program, name);
  const names = ["uVarianceField", "uDensityField", "uErrorField", "uGridSize", "uSurface", "uPass", "uMatrix", "uFlatRect", "uSpan", "uZScale", "uKind", "uSqrtColor", "uLimit", "uPaintSize", "uDpr", "uRange", "uStopCount", "uStopPositions[0]", "uStopColors[0]", "uSupport", "uHighVariance", "uHighError", "uOverlap", "uSupportInk", "uVarianceInk", "uErrorInk", "uOverlapInk", "uHatchInk", "uHatch", "uDensityCutoff", "uVarianceThreshold", "uErrorThreshold", "uHasVariance", "uHasError"];
  const u = Object.fromEntries(names.map(name => [name, uniform(name)]));
  const quad = geometry(gl, 2), surface = geometry(gl, GRID_SIZE);
  const fields = Array.from({ length: 3 }, (_, unit) => {
    const texture = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array(1));
    return { texture, source: null, size: 1, converted: null };
  });
  gl.useProgram(program);
  for (const [unit, name] of ["uVarianceField", "uDensityField", "uErrorField"].entries()) gl.uniform1i(u[name], unit);
  for (const [name, value] of Object.entries({ uSupport: OVERLAP_STYLE.support, uHighVariance: OVERLAP_STYLE.variance, uHighError: OVERLAP_STYLE.error, uOverlap: OVERLAP_STYLE.overlap, uSupportInk: OVERLAP_STYLE.supportOutline, uVarianceInk: OVERLAP_STYLE.varianceOutline, uErrorInk: OVERLAP_STYLE.errorOutline, uOverlapInk: OVERLAP_STYLE.overlapOutline, uHatchInk: OVERLAP_STYLE.hatch })) gl.uniform3fv(u[name], rgb(value));
  gl.uniform3f(u.uHatch, OVERLAP_STYLE.hatchSpacing, OVERLAP_STYLE.hatchWidth, OVERLAP_STYLE.hatchOpacity);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  let paletteKey = "", range = [0, 0];
  function upload(unit, values, n) {
    const field = fields[unit];
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, field.texture);
    if (!values || (field.source === values && field.size === n)) return false;
    // The decoded Float64 values remain authoritative for statistics and
    // readouts; only the visual GPU field uses standard full Float32 precision.
    const pixels = values instanceof Float32Array ? values : Float32Array.from(values);
    if (field.size !== n) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n, n, 0, gl.RED, gl.FLOAT, pixels);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RED, gl.FLOAT, pixels);
    field.source = values; field.size = n; field.converted = pixels;
    return true;
  }
  function draw(spec, frame) {
    if (gl.isContextLost()) return false;
    gl.useProgram(program);
    const n = spec.axis.length, surfaceMode = frame.mode === "surface", isOverlap = spec.kind === "overlap";
    if (upload(0, spec.values, n)) {
      let minimum = Infinity, maximum = -Infinity;
      for (const value of spec.values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); }
      range = [minimum, maximum];
    }
    upload(1, spec.density, n); upload(2, spec.errors, n);
    const stops = spec.colorStops?.length >= 2 ? spec.colorStops : [[0, COLORS.paper], [1, spec.color || "#626d7c"]];
    if (stops.length > MAX_STOPS) throw new Error(`The field palette supports up to ${MAX_STOPS} exact color stops`);
    const nextPalette = stops.map(stop => stop.join(":")).join(",");
    if (paletteKey !== nextPalette) {
      const positions = new Float32Array(MAX_STOPS), colors = new Float32Array(MAX_STOPS * 3);
      for (let i = 0; i < stops.length; i++) { positions[i] = stops[i][0]; colors.set(rgb(stops[i][1]), i * 3); }
      gl.uniform1i(u.uStopCount, stops.length); gl.uniform1fv(u["uStopPositions[0]"], positions); gl.uniform3fv(u["uStopColors[0]"], colors);
      paletteKey = nextPalette;
    }
    gl.uniform1i(u.uGridSize, n); gl.uniform1i(u.uSurface, surfaceMode); gl.uniform1i(u.uKind, isOverlap ? 1 : spec.analysis && spec.density ? 2 : 0);
    gl.uniform1i(u.uSqrtColor, !isOverlap && spec.colorScale === "sqrt");
    gl.uniform1f(u.uSpan, frame.span); gl.uniform1f(u.uZScale, frame.span * .58 / spec.limit);
    gl.uniform1f(u.uLimit, spec.limit); gl.uniform1f(u.uPaintSize, Math.max(8, Math.round(frame.side / 8) * 8));
    gl.uniform1f(u.uDpr, canvas.width / frame.width); gl.uniform2fv(u.uRange, range);
    gl.uniform4f(u.uFlatRect, 2 * frame.left / frame.width - 1, 1 - 2 * frame.bottom / frame.height, 2 * frame.side / frame.width, 2 * frame.side / frame.height);
    if (surfaceMode) gl.uniformMatrix4fv(u.uMatrix, false, frame.matrix);
    const analysis = spec.analysis;
    gl.uniform1f(u.uDensityCutoff, analysis?.densityCutoff ?? 0); gl.uniform1f(u.uVarianceThreshold, analysis?.varianceThreshold ?? 0); gl.uniform1f(u.uErrorThreshold, analysis?.errorThreshold ?? 0);
    gl.uniform1i(u.uHasVariance, Boolean(analysis?.varianceCount)); gl.uniform1i(u.uHasError, Boolean(analysis?.errorCount));
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const mesh = surfaceMode ? surface : quad;
    gl.bindVertexArray(mesh.vao);
    if (surfaceMode && isOverlap) {
      gl.uniform1i(u.uPass, 1); gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.uniform1i(u.uPass, 0); gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    return true;
  }
  return { draw };
}
