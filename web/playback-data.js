// The worker owns decompression and analytic evaluation. Only a small window
// of ready, transferable typed-array frames is retained by the page.
export function createPlaybackData() {
  const worker = new Worker(new URL("./playback-worker.js?v=smooth-time-1", import.meta.url), { type: "module" });
  const waiting = new Map(), pending = new Map(), cache = new Map();
  let serial = 0, manifest, queue = [], running = 0, disposed = false, fatal = null, focusIndex = -1, focusEnd = -1;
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
    const item = cache.get(index);
    return item?.fieldFrame && (!errors || item.errorFrame) ? item : null;
  }
  function remember(index, result) {
    const previous = cache.get(index);
    const value = {
      fieldFrame: result.fieldFrame || previous?.fieldFrame || null,
      errorFrame: result.errorFrame || previous?.errorFrame || null,
    };
    cache.delete(index); cache.set(index, value);
    // 40 frames are approximately 34 MiB of analytic arrays, independent of
    // the number of exported times. The worker's compressed chunk cache is
    // bounded separately.
    while (cache.size > 40) cache.delete(cache.keys().next().value);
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
  function prefetch(index, { errors = false, ahead = 28 } = {}) {
    if (!manifest || disposed) return;
    queue = Array.from({ length: Math.min(ahead, manifest.times.length - index - 1) }, (_, offset) => ({ index: index + offset + 1, errors }));
    if (errors) worker.postMessage({ type: "prefetch-errors", index, ahead });
    pump();
  }
  function focus(index, { errors = false, ahead = 28 } = {}) {
    queue = [];
    focusIndex = index; focusEnd = index + ahead;
    worker.postMessage({ type: "focus", index, errors, ahead });
  }
  return {
    async init() {
      manifest = await request({ type: "init", url: new URL("../data/playback/index.json.gz", import.meta.url).href });
      return manifest;
    },
    peek, get, prefetch, focus,
    dispose() {
      disposed = true; queue = []; worker.terminate();
      for (const task of waiting.values()) task.reject(new Error("재생 준비가 중단됐습니다."));
      waiting.clear(); cache.clear();
    },
  };
}
