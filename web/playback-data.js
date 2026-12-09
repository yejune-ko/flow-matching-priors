// The worker owns decompression and analytic evaluation. Only a small window
// of ready, transferable typed-array frames is retained by the page.
const CACHE_BYTES = 40 * 1024 * 1024, CACHE_FRAMES = 40;

function byteLength(item) {
  const buffers = new Set();
  for (const prior of ["gaussian", "gmm"]) {
    for (const values of Object.values(item.fieldFrame?.[prior] || {})) if (ArrayBuffer.isView(values)) buffers.add(values.buffer);
    for (const values of Object.values(item.errorFrame?.errors?.[prior] || {})) if (ArrayBuffer.isView(values)) buffers.add(values.buffer);
  }
  return [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
}

export function createPlaybackData() {
  const worker = new Worker(new URL("./playback-worker.js?v=asymmetric-targets-1", import.meta.url), { type: "module" });
  const waiting = new Map(), pending = new Map(), cache = new Map();
  let serial = 0, manifest, queue = [], running = 0, disposed = false, fatal = null, focusIndex = -1, focusEnd = -1;
  let cacheBytes = 0, recommendedLookahead = 28;
  const failures = new Map();
  function request(message) {
    if (fatal || disposed) return Promise.reject(fatal || new Error("재생 준비가 중단됐습니다."));
    const id = ++serial;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.postMessage({ ...message, id });
    });
  }
  worker.onmessage = ({ data }) => {
    const task = waiting.get(data.id);
    if (!task) return;
    waiting.delete(data.id);
    if (data.error) task.reject(Object.assign(new Error(data.error), { name: data.errorName || "Error" }));
    else task.resolve(data.result);
  };
  worker.onerror = event => {
    const error = Object.assign(new Error(event.message || "재생 데이터를 준비하지 못했습니다."), { name: "WorkerError" });
    fatal = error;
    for (const task of waiting.values()) task.reject(error);
    waiting.clear();
  };
  function peek(index, errors = false) {
    const entry = cache.get(index);
    if (!entry?.item.fieldFrame || (errors && !entry.item.errorFrame)) return null;
    cache.delete(index); cache.set(index, entry);
    return entry.item;
  }
  function remember(index, result) {
    const previous = cache.get(index);
    const value = {
      fieldFrame: result.fieldFrame || previous?.item.fieldFrame || null,
      errorFrame: result.errorFrame || previous?.item.errorFrame || null,
    };
    if (previous) { cache.delete(index); cacheBytes -= previous.bytes; }
    const bytes = byteLength(value);
    cache.set(index, { item: value, bytes }); cacheBytes += bytes;
    // Posterior arrays grow with the number of target components. Bound actual
    // retained buffers, not just the number of frames, for every selected target.
    while (cache.size > CACHE_FRAMES || cacheBytes > CACHE_BYTES) {
      const oldest = cache.keys().next().value;
      cacheBytes -= cache.get(oldest).bytes; cache.delete(oldest);
    }
    return value;
  }
  async function get(index, { errors = false } = {}) {
    const ready = peek(index, errors);
    if (ready) return ready;
    const key = `${index}/${errors}`;
    if (pending.has(key)) return pending.get(key);
    const retainedField = peek(index)?.fieldFrame;
    const message = { type: "frame", index, errors, field: !retainedField };
    const promise = request(message)
      .catch(error => {
        // A drag may return to a just-cancelled chunk before its old promise
        // settles. Retry it only if it belongs to the latest requested window.
        if (error.name === "AbortError" && index >= focusIndex && index <= focusEnd) return request(message);
        throw error;
      })
      .then(async result => {
        if (disposed) throw new Error("재생 준비가 중단됐습니다.");
        let item = remember(index, { ...result, fieldFrame: result.fieldFrame || retainedField });
        // A distant seek can evict its old analytic entry while a slow error
        // chunk is downloading. Reconstruct that entry before resolving.
        if (!item.fieldFrame) item = remember(index, await request({ type: "frame", index, errors: false, field: true }));
        return item;
      })
      .finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  }
  function pump() {
    if (disposed) return;
    while (running < 3 && queue.length) {
      const item = queue.shift(), key = `${item.index}/${item.errors}`;
      if (peek(item.index, item.errors) || Date.now() - (failures.get(key) || 0) < 5000) continue;
      running++;
      get(item.index, { errors: item.errors }).catch(() => failures.set(key, Date.now())).finally(() => { running--; pump(); });
    }
  }
  function prefetch(index, { errors = false, ahead = recommendedLookahead } = {}) {
    if (!manifest || disposed) return;
    ahead = Math.min(recommendedLookahead, Math.max(0, Math.floor(ahead)));
    queue = Array.from({ length: Math.min(ahead, manifest.times.length - index - 1) }, (_, offset) => ({ index: index + offset + 1, errors }));
    if (errors) worker.postMessage({ type: "prefetch-errors", index, ahead });
    pump();
  }
  function focus(index, { errors = false, ahead = recommendedLookahead } = {}) {
    if (!manifest || disposed) return;
    ahead = Math.min(recommendedLookahead, Math.max(0, Math.floor(ahead)));
    queue = [];
    focusIndex = index; focusEnd = index + ahead;
    worker.postMessage({ type: "focus", index, errors, ahead });
  }
  return {
    async init(manifestURL = new URL("../data/playback/index.json.gz", import.meta.url)) {
      const url = new URL(manifestURL, globalThis.location?.href || import.meta.url).href;
      manifest = await request({ type: "init", url });
      const pairs = Object.values(manifest.pair_order).reduce((sum, entries) => sum + entries.length, 0);
      const frameBytes = manifest.axis.length ** 2 * (8 * (8 + 3 * pairs) + 4 * manifest.errors.fields.length);
      const capacity = Math.min(CACHE_FRAMES, Math.floor(CACHE_BYTES / frameBytes));
      recommendedLookahead = Math.max(1, Math.min(28, capacity - 8));
      return manifest;
    },
    get recommendedLookahead() { return recommendedLookahead; },
    peek, get, prefetch, focus,
    dispose() {
      disposed = true; queue = []; worker.terminate();
      for (const task of waiting.values()) task.reject(new Error("재생 준비가 중단됐습니다."));
      waiting.clear(); pending.clear(); cache.clear(); failures.clear(); cacheBytes = 0;
    },
  };
}
