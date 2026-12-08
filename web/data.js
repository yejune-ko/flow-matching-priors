const dataRoot = new URL("../data/", import.meta.url);
const textDecoder = new TextDecoder();
const step1 = "01_experiment_setup/v2";
const step2 = "02_exact_velocity/v1";
const step3 = "03_field_grid/v1";
const priors = ["gaussian", "gmm"];

async function download(path) {
  const response = await fetch(new URL(path, dataRoot));
  if (!response.ok) {
    throw new Error(`Colab 파일을 읽을 수 없다 (${response.status}): ${path}`);
  }
  return response.arrayBuffer();
}

async function sha256(buffer) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("데이터 검증에는 HTTPS 또는 localhost 연결이 필요하다.");
  }
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

async function loadStage(id, names) {
  const bytes = await download(`${id}/manifest.json`);
  const manifest = JSON.parse(textDecoder.decode(bytes));
  const notebookName = id.split("/")[0];
  if (manifest.dataset_id !== id || manifest.producer?.notebook !== `notebooks/${notebookName}.ipynb`) {
    throw new Error(`Colab 생성 기록이 일치하지 않는다: ${id}`);
  }
  const files = await Promise.all(names.map(async name => {
    const buffer = await download(`${id}/${name}`);
    const hash = await sha256(buffer);
    if (hash !== manifest.artifacts?.[name]?.sha256) {
      throw new Error(`파일 SHA-256이 일치하지 않는다: ${id}/${name}`);
    }
    return [name, buffer];
  }));
  return { id, manifest, manifestHash: await sha256(bytes), files: Object.fromEntries(files) };
}

// NumPy ZIP64 로컬 헤더의 크기 대신 중앙 디렉터리에 기록된 크기를 읽는다.
function readDirectory(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  let end = buffer.byteLength - 22;
  const minimum = Math.max(0, end - 65535);
  while (end >= minimum && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < minimum || u16(end + 4) !== 0 || u16(end + 6) !== 0) {
    throw new Error("NPZ 중앙 디렉터리가 올바르지 않다.");
  }
  const entries = new Map();
  const count = u16(end + 10);
  let cursor = u32(end + 16);
  for (let i = 0; i < count; i++) {
    if (u32(cursor) !== 0x02014b50) throw new Error("NPZ 항목 헤더가 올바르지 않다.");
    const method = u16(cursor + 10);
    const compressedSize = u32(cursor + 20);
    const size = u32(cursor + 24);
    const nameSize = u16(cursor + 28);
    const local = u32(cursor + 42);
    const name = textDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameSize));
    if (u32(local) !== 0x04034b50 || entries.has(name)) throw new Error(`NPZ 항목 오류: ${name}`);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + compressedSize > buffer.byteLength) throw new Error(`NPZ 항목 크기 오류: ${name}`);
    entries.set(name, { method, size, content: bytes.subarray(start, start + compressedSize) });
    cursor += 46 + nameSize + u16(cursor + 30) + u16(cursor + 32);
  }
  return entries;
}

async function readArray(entries, name, expectedShape) {
  const entry = entries.get(`${name}.npy`);
  if (!entry) throw new Error(`NPZ 배열 누락: ${name}`);
  let buffer;
  if (entry.method === 0) {
    buffer = entry.content.slice().buffer;
  } else if (entry.method === 8) {
    const stream = new Blob([entry.content]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    buffer = await new Response(stream).arrayBuffer();
  } else {
    throw new Error(`지원하지 않는 NPZ 압축 형식: ${entry.method}`);
  }
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length !== entry.size || bytes[0] !== 0x93 ||
      textDecoder.decode(bytes.subarray(1, 6)) !== "NUMPY" || ![1, 2, 3].includes(bytes[6])) {
    throw new Error(`NumPy 배열 헤더 오류: ${name}`);
  }
  const headerStart = bytes[6] === 1 ? 10 : 12;
  const headerSize = bytes[6] === 1 ? view.getUint16(8, true) : view.getUint32(8, true);
  const dataStart = headerStart + headerSize;
  const header = textDecoder.decode(bytes.subarray(headerStart, dataStart));
  const type = /'descr':\s*'(<(?:f4|f8|i8))'/.exec(header)?.[1];
  const dimensions = /'shape':\s*\(([\d, ]*)\)/.exec(header)?.[1];
  if (!type || dimensions === undefined || !/'fortran_order':\s*False/.test(header)) {
    throw new Error(`지원하지 않는 NumPy 배열 형식: ${name}`);
  }
  const shape = dimensions.split(",").map(value => value.trim()).filter(Boolean).map(Number);
  const count = shape.reduce((total, n) => total * n, 1);
  if (shape.length !== expectedShape.length || !shape.every((n, i) => n === expectedShape[i]) ||
      dataStart + count * Number(type[2]) !== bytes.length) {
    throw new Error(`NumPy 배열 크기 불일치: ${name}`);
  }
  if (type === "<f4") return new Float32Array(buffer, dataStart, count);
  if (type === "<f8") return new Float64Array(buffer, dataStart, count);
  // 성분 번호의 정수 정밀도를 유지한다.
  const ids = new BigInt64Array(buffer, dataStart, count);
  return Int32Array.from(ids, v => {
    if (v < -2147483648n || v > 2147483647n) throw new Error(`성분 번호 범위 오류: ${name}`);
    return Number(v);
  });
}

export async function loadExperiment() {
  const [setup, exact, fieldGrid] = await Promise.all([
    loadStage(step1, ["checks.json", "samples.npz"]),
    loadStage(step2, ["checks.json"]),
    loadStage(step3, ["grid.json", "fields.npz"]),
  ]);
  const fileHashes = new Map();
  for (const stage of [setup, exact, fieldGrid]) {
    const prefix = `data/${stage.id}/`;
    fileHashes.set(prefix + "manifest.json", stage.manifestHash);
    for (const name of Object.keys(stage.files)) {
      fileHashes.set(prefix + name, stage.manifest.artifacts[name].sha256);
    }
    for (const [path, hash] of Object.entries(stage.manifest.inputs ?? {})) {
      if (fileHashes.get(path) !== hash) throw new Error(`선행 단계의 생성 기록이 일치하지 않는다: ${path}`);
    }
  }
  const step1Checks = JSON.parse(textDecoder.decode(setup.files["checks.json"]));
  const checks = JSON.parse(textDecoder.decode(exact.files["checks.json"]));
  if (step1Checks.status !== "passed" || checks.status !== "passed") throw new Error("Colab 검증 미통과");
  const config = setup.manifest.parameters;
  const grid = JSON.parse(textDecoder.decode(fieldGrid.files["grid.json"]));
  const [nt, ny, nx] = grid.shape;
  if (ny !== nx || grid.dimension_order.join(",") !== "time,y,x") throw new Error("격자 축 불일치");
  const sampleArchive = readDirectory(setup.files["samples.npz"]);
  const fieldArchive = readDirectory(fieldGrid.files["fields.npz"]);
  const [axisNumbers, timeNumbers] = await Promise.all([
    readArray(fieldArchive, "axis", [nx]), readArray(fieldArchive, "times", [nt]),
  ]);
  const axis = Array.from(axisNumbers);
  const times = Array.from(timeNumbers);
  const samples = {};
  const arrays = new Map();
  await Promise.all(priors.map(async prior => {
    const pairCount = grid.pair_order[prior].length;
    const tails = { density: [], variance: [], within: [], between: [], entropy: [],
                    velocity: [2], weights: [pairCount], pair_velocity: [pairCount, 2] };
    const sampleCount = config.samples_per_prior;
    const endpoints = ["x0", "x1", "source_id", "target_id"];
    const pointJobs = endpoints.map(async key => {
      const point = key === "x0" || key === "x1";
      const shape = point ? [sampleCount, 2] : [sampleCount];
      const values = await readArray(sampleArchive, `${prior}_${key}`, shape);
      return [key, values.slice(0, Math.min(400, sampleCount) * (point ? 2 : 1))];
    });
    const fieldJobs = Object.entries(tails).map(async ([key, tail]) => {
      const name = `${prior}_${key}`;
      arrays.set(name, await readArray(fieldArchive, name, [nt, ny, nx, ...tail]));
    });
    const [points] = await Promise.all([Promise.all(pointJobs), Promise.all(fieldJobs)]);
    samples[prior] = Object.fromEntries(points);
  }));
  function field(prior, timeIndex, key) {
    const array = arrays.get(`${prior}_${key}`);
    if (!array || !Number.isInteger(timeIndex) || timeIndex < 0 || timeIndex >= nt) {
      throw new Error(`격자 프레임 요청 오류: ${prior}, ${timeIndex}, ${key}`);
    }
    const size = array.length / nt;
    return array.subarray(timeIndex * size, (timeIndex + 1) * size);
  }
  return { axis, times, grid, config, samples, checks, step1Checks, field };
}
