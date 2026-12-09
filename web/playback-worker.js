// Exact Gaussian conditioning coefficients are exported at every time. This
// reconstructs their grids; it does not interpolate old snapshots in time.
let index, base;
const chunks = new Map(), downloads = new Map();
const PRIORS = ["gaussian", "gmm"];
const COEFFICIENT_FIELDS = ["meanX", "meanY", "invXX", "invXY", "invYY", "logNorm", "Axx", "Axy", "Ayx", "Ayy", "offsetX", "offsetY", "within"];
const ERROR_FIELDS = ["gaussian.cfm", "gaussian.oracle", "gmm.cfm", "gmm.oracle"];
const sevenDigits = value => Number(value.toPrecision(7));

function validateIndex(candidate) {
  const invalid = detail => { throw new Error(`재생 데이터 형식이 올바르지 않습니다: ${detail}`); };
  const uniform = values => Array.isArray(values) && values.length >= 2 && values.every(Number.isFinite)
    && values.at(-1) > values[0] && values.every((value, i) =>
      Math.abs(value - (values[0] + i * (values.at(-1) - values[0]) / (values.length - 1))) <= 1e-9);
  if (candidate?.format !== 1 || !uniform(candidate.axis) || !uniform(candidate.times)
      || Math.abs(candidate.times[0]) > 1e-9 || Math.abs(candidate.times.at(-1) - 1) > 1e-9) invalid("좌표 또는 시간 격자");
  if (!Array.isArray(candidate.coefficient_fields) || candidate.coefficient_fields.length !== COEFFICIENT_FIELDS.length
      || candidate.coefficient_fields.some((field, i) => field !== COEFFICIENT_FIELDS[i])) invalid("계수 순서");
  const pairCounts = {};
  for (const prior of PRIORS) {
    const pairs = candidate.pair_order?.[prior];
    if (!Array.isArray(pairs) || !pairs.length || pairs.some(pair => !Array.isArray(pair) || pair.length !== 2
        || pair.some(value => !Number.isInteger(value) || value < 0))
        || new Set(pairs.map(pair => pair.join("/"))).size !== pairs.length) invalid(`${prior} 성분 순서`);
    pairCounts[prior] = pairs.length;
  }
  if (!Array.isArray(candidate.coefficients) || candidate.coefficients.length !== candidate.times.length) invalid("시간별 계수 개수");
  for (const frame of candidate.coefficients) for (const prior of PRIORS) {
    const rows = frame?.[prior];
    if (!Array.isArray(rows) || rows.length !== pairCounts[prior] || rows.some(row => !Array.isArray(row)
        || row.length !== COEFFICIENT_FIELDS.length || !row.every(Number.isFinite))) invalid(`${prior} 계수 크기`);
  }
  const errors = candidate.errors;
  if (errors?.dtype !== "float32-le" || !["byte-shuffle-gzip", "temporal-delta2-zigzag-byte-shuffle-gzip"].includes(errors.encoding)
      || errors.layout !== "frame-field-y-x" || !Array.isArray(errors.fields) || errors.fields.length !== ERROR_FIELDS.length
      || new Set(errors.fields).size !== ERROR_FIELDS.length || ERROR_FIELDS.some(field => !errors.fields.includes(field))) invalid("오차 필드");
  if (!Array.isArray(errors.chunks) || !errors.chunks.length) invalid("오차 데이터 조각");
  let next = 0;
  const paths = new Set();
  for (const chunk of errors.chunks) {
    if (chunk.start !== next || !Number.isInteger(chunk.count) || chunk.count < 1
        || chunk.byte_length !== chunk.count * errors.fields.length * candidate.axis.length ** 2 * 4
        || typeof chunk.path !== "string" || !chunk.path || paths.has(chunk.path)) invalid("오차 데이터 범위 또는 크기");
    next += chunk.count; paths.add(chunk.path);
  }
  if (next !== candidate.times.length) invalid("오차 데이터 시간 범위");
  const point = candidate.initial_selection;
  if (!point || !Number.isInteger(point.time_index) || point.time_index < 0 || point.time_index >= candidate.times.length
      || ![point.ix, point.iy].every(value => Number.isInteger(value) && value >= 0 && value < candidate.axis.length)) invalid("초기 선택 위치");
  if (candidate.target_id !== undefined && (typeof candidate.target_id !== "string" || !candidate.target_id)) invalid("목표 분포 식별자");
}

async function readRawBytes(url, cache = "default", signal) {
  const response = await fetch(url, { cache, signal });
  if (!response.ok) throw new Error(`데이터 요청 실패: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function unpackGzip(bytes) {
  if (bytes[0] === 31 && bytes[1] === 139) {
    if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 압축 데이터 읽기를 지원하지 않습니다.");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return bytes;
}

async function readBytes(url, cache = "default", signal) {
  return unpackGzip(await readRawBytes(url, cache, signal));
}

async function verifyHash(bytes, expected) {
  if (!globalThis.crypto?.subtle) throw new Error("이 브라우저는 데이터 무결성 검증을 지원하지 않습니다.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const actual = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== expected) throw new Error("재생 데이터의 해시가 일치하지 않습니다.");
}

async function readIndex(url) {
  const first = JSON.parse(new TextDecoder().decode(await readBytes(url, "no-cache")));
  if (first.transport_format === undefined) return first;
  const validHash = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
  const validLength = value => Number.isSafeInteger(value) && value > 0;
  if (first.transport_format !== 1 || first.encoding !== "gzip-split" || !Array.isArray(first.parts) || !first.parts.length
      || !validLength(first.compressed_byte_length) || !validLength(first.uncompressed_byte_length)
      || !validHash(first.compressed_sha256) || !validHash(first.uncompressed_sha256)
      || first.parts.some(part => !part || typeof part.path !== "string" || !part.path
        || !validLength(part.byte_length) || !validHash(part.sha256))
      || first.parts.reduce((sum, part) => sum + part.byte_length, 0) !== first.compressed_byte_length) {
    throw new Error("재생 데이터 전송 형식이 올바르지 않습니다.");
  }
  // Fragments are consecutive raw gzip bytes. The first fragment must never
  // be decompressed on its own; validate, join, then unpack the exact manifest.
  const parts = await Promise.all(first.parts.map(async part => {
    const bytes = await readRawBytes(new URL(part.path, url), "force-cache");
    if (bytes.byteLength !== part.byte_length) throw new Error("재생 데이터 조각의 크기가 일치하지 않습니다.");
    await verifyHash(bytes, part.sha256);
    return bytes;
  }));
  const compressed = new Uint8Array(first.compressed_byte_length);
  let offset = 0;
  for (const part of parts) { compressed.set(part, offset); offset += part.byteLength; }
  await verifyHash(compressed, first.compressed_sha256);
  if (compressed[0] !== 31 || compressed[1] !== 139) throw new Error("재생 데이터 압축 형식이 올바르지 않습니다.");
  const unpacked = await unpackGzip(compressed);
  if (unpacked.byteLength !== first.uncompressed_byte_length) throw new Error("재생 데이터 압축 해제 크기가 일치하지 않습니다.");
  await verifyHash(unpacked, first.uncompressed_sha256);
  return JSON.parse(new TextDecoder().decode(unpacked));
}

function analyticFrame(ti) {
  const axis = index.axis, n = axis.length, count = n * n;
  const frame = { time_index: ti, t: index.times[ti], ...(index.target_id ? { target_id: index.target_id } : {}) };
  for (const prior of PRIORS) {
    const coefficients = index.coefficients[ti][prior], pairs = coefficients.length;
    const density = new Float64Array(count), variance = new Float64Array(count);
    const velocity = new Float64Array(count * 2), weights = new Float64Array(count * pairs);
    const pair_velocity = new Float64Array(count * pairs * 2), logs = new Float64Array(pairs);
    for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
      const cell = iy * n + ix, x = axis[ix], y = axis[iy];
      let peak = -Infinity;
      for (let k = 0; k < pairs; k++) {
        const c = coefficients[k], dx = x - c[0], dy = y - c[1];
        logs[k] = c[5] - .5 * (c[2] * dx * dx + 2 * c[3] * dx * dy + c[4] * dy * dy);
        peak = Math.max(peak, logs[k]);
        const offset = 2 * (cell * pairs + k);
        pair_velocity[offset] = c[6] * x + c[7] * y + c[10];
        pair_velocity[offset + 1] = c[8] * x + c[9] * y + c[11];
      }
      let normalizer = 0;
      for (let k = 0; k < pairs; k++) { logs[k] = Math.exp(logs[k] - peak); normalizer += logs[k]; }
      let vx = 0, vy = 0, within = 0;
      for (let k = 0; k < pairs; k++) {
        const offset = cell * pairs + k, weight = logs[k] / normalizer;
        weights[offset] = weight;
        vx += weight * pair_velocity[2 * offset]; vy += weight * pair_velocity[2 * offset + 1];
        within += weight * coefficients[k][12];
      }
      let between = 0;
      for (let k = 0; k < pairs; k++) {
        const offset = cell * pairs + k;
        between += weights[offset] * ((pair_velocity[2 * offset] - vx) ** 2 + (pair_velocity[2 * offset + 1] - vy) ** 2);
      }
      // Match the original export's seven significant digits, including its
      // exact endpoint ties, before computing the spatial overlap statistic.
      density[cell] = sevenDigits(Math.exp(peak) * normalizer);
      variance[cell] = sevenDigits(within + between);
      velocity[cell * 2] = vx; velocity[cell * 2 + 1] = vy;
    }
    frame[prior] = { density, variance, velocity, weights, pair_velocity };
  }
  return frame;
}

async function loadChunk(chunk) {
  if (chunks.has(chunk.path)) {
    const values = chunks.get(chunk.path); chunks.delete(chunk.path); chunks.set(chunk.path, values); return values;
  }
  if (downloads.has(chunk.path)) return downloads.get(chunk.path).promise;
  const controller = new AbortController();
  const task = (async () => {
    const bytes = await readBytes(new URL(chunk.path, base), "force-cache", controller.signal);
    const expected = chunk.count * index.errors.fields.length * index.axis.length ** 2 * 4;
    if (bytes.byteLength !== chunk.byte_length || bytes.byteLength !== expected) throw new Error("압축 데이터 크기가 일치하지 않습니다.");
    const count = bytes.length / 4, restored = new Uint8Array(bytes.length);
    for (let byte = 0; byte < 4; byte++) for (let i = 0; i < count; i++) restored[4 * i + byte] = bytes[byte * count + i];
    const words = new Uint32Array(restored.buffer);
    // The wire format is explicitly little-endian, not host-dependent.
    if (new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1) {
      const view = new DataView(restored.buffer);
      for (let i = 0; i < count; i++) words[i] = view.getUint32(i * 4, true);
    }
    if (index.errors.encoding === "temporal-delta2-zigzag-byte-shuffle-gzip") {
      const stride = index.errors.fields.length * index.axis.length ** 2;
      for (let i = stride; i < count; i++) {
        const value = words[i], residual = (value >>> 1) ^ -(value & 1);
        words[i] = residual + (i < 2 * stride ? words[i - stride] : 2 * words[i - stride] - words[i - 2 * stride]);
      }
    }
    const values = new Float32Array(restored.buffer);
    if (values.some(value => !Number.isFinite(value) || value < 0)) throw new Error("오차 데이터에 유효하지 않은 값이 있습니다.");
    chunks.set(chunk.path, values);
    while (chunks.size > 4) chunks.delete(chunks.keys().next().value);
    return values;
  })().finally(() => { if (downloads.get(chunk.path)?.promise === task) downloads.delete(chunk.path); });
  downloads.set(chunk.path, { promise: task, controller });
  return task;
}

async function errorFrame(ti) {
  const chunk = index.errors.chunks.find(c => ti >= c.start && ti < c.start + c.count);
  if (!chunk) throw new Error("시점에 해당하는 오차 데이터가 없습니다.");
  const values = await loadChunk(chunk), n = index.axis.length ** 2;
  const start = (ti - chunk.start) * index.errors.fields.length * n;
  const errors = { gaussian: {}, gmm: {} };
  index.errors.fields.forEach((field, k) => {
    const [prior, model] = field.split(".");
    errors[prior][model] = values.slice(start + k * n, start + (k + 1) * n);
  });
  return { time_index: ti, time: index.times[ti], errors, ...(index.target_id ? { target_id: index.target_id } : {}) };
}

function transfers(result) {
  const buffers = [];
  for (const prior of PRIORS) {
    if (result.fieldFrame) for (const values of Object.values(result.fieldFrame[prior])) buffers.push(values.buffer);
    if (result.errorFrame) for (const values of Object.values(result.errorFrame.errors[prior])) buffers.push(values.buffer);
  }
  return buffers;
}

self.onmessage = async ({ data }) => {
  if (data.type === "focus") {
    if (!index) return;
    const last = Math.min(index.times.length - 1, data.index + data.ahead);
    const allowed = new Set(data.errors ? index.errors.chunks.filter(c => c.start <= last && c.start + c.count > data.index).map(c => c.path) : []);
    for (const [path, download] of downloads) if (!allowed.has(path)) { downloads.delete(path); download.controller.abort(); }
    return;
  }
  if (data.type === "prefetch-errors") {
    if (!index) return;
    const last = Math.min(index.times.length - 1, data.index + data.ahead);
    const needed = index.errors.chunks.filter(c => c.start <= last && c.start + c.count > data.index);
    // At most three network requests cover the playback look-ahead window.
    for (const chunk of needed.slice(0, 3)) loadChunk(chunk).catch(() => {});
    return;
  }
  try {
    if (data.type === "init") {
      const candidate = await readIndex(data.url);
      validateIndex(candidate);
      base = new URL(".", data.url); index = candidate;
      const { coefficients, ...manifest } = index;
      self.postMessage({ id: data.id, result: manifest });
    } else if (data.type === "frame") {
      if (!index || !Number.isInteger(data.index) || data.index < 0 || data.index >= index.times.length) throw new Error("시점 범위가 올바르지 않습니다.");
      // Fetch first; CPU evaluation never blocks the page's controls or paint.
      const errors = data.errors ? await errorFrame(data.index) : null;
      const result = { fieldFrame: data.field ? analyticFrame(data.index) : null, errorFrame: errors };
      self.postMessage({ id: data.id, result }, transfers(result));
    }
  } catch (error) { self.postMessage({ id: data.id, error: error.message, errorName: error.name }); }
};
