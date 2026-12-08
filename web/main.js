import { scatter, heatmap, hitPoint, overlapCurve } from "./plots.js";

const $ = id => document.getElementById(id);
const priorNames = { gaussian: "Gaussian", gmm: "GMM" };
const objectives = ["cfm", "oracle"];
const priors = Object.keys(priorNames);
const localPath = "./data/local_variance/";
const modelPath = "./data/learned_errors/";
const state = { time: 0, point: { ix: 32, iy: 32 }, prior: "gaussian", revealed: false };
let setup, localIndex, modelIndex, fieldFrame, errorFrame;

// 지도는 선택한 시점만 내려받는다. HTTP 요청이 역순으로 끝나도 현재 시점을 유지한다.
async function readJSON(path, optional = false) {
  const response = await fetch(path);
  if (optional && response.status === 404) return null;
  if (!response.ok) throw new Error(`${response.status} · ${path}`);
  if (!path.endsWith(".gz")) return response.json();
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes));
  const decoded = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(decoded).json();
}

const frameCache = new Map();
function loadFrame(path) {
  if (!frameCache.has(path)) {
    if (frameCache.size >= 8) frameCache.delete(frameCache.keys().next().value);
    const pending = readJSON(path).catch(error => {
      frameCache.delete(path);
      throw error;
    });
    frameCache.set(path, pending);
  }
  return frameCache.get(path);
}

function format(x, digits = 3) {
  return Number.isFinite(x) ? x.toFixed(digits) : "—";
}
function percent(x) {
  return Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : "—";
}
function signed(x) {
  return `${x > 0 ? "+" : ""}${format(x)}`;
}
function table(headers, rows) {
  const element = document.createElement("table");
  const heading = element.createTHead().insertRow();
  for (const name of headers) {
    const cell = textElement("th", name);
    cell.scope = "col";
    heading.append(cell);
  }
  const body = element.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  return element;
}
function textElement(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

// 첫 장면은 고정된 endpoint 표본을 보간한다. 세 장면에 같은 t를 전달한다.
function drawSamples() {
  if (!setup || !localIndex) return;
  const t = localIndex.times[state.time];
  scatter($("scatter-gaussian"), localIndex.axis, setup.samples.gaussian, t, "#236d98");
  scatter($("scatter-gmm"), localIndex.axis, setup.samples.gmm, t, "#bd592e");
}
function updatePointLabel() {
  const { axis, times } = localIndex;
  const { ix, iy } = state.point;
  const coordinate = `t = ${format(times[state.time], 2)}   (x, y) = (${format(axis[ix])}, ${format(axis[iy])})`;
  $("point").textContent = fieldFrame ? `${coordinate}   ΔV = ${signed(fieldFrame.delta[iy * axis.length + ix])}` : coordinate;
  $("ml-point").textContent = coordinate;
}

// 둘째 장면의 표와 지도는 동일한 격자점의 pair posterior와 conditional mean을 읽는다.
function drawLocal() {
  updatePointLabel();
  if (!fieldFrame) return;
  const { axis, pair_order: pairs, delta_limit: limit } = localIndex;
  const i = state.point.iy * axis.length + state.point.ix;
  heatmap($("delta"), axis, fieldFrame.delta, limit, state.point, fieldFrame);
  const details = $("details");
  details.replaceChildren();
  for (const prior of priors) {
    const field = fieldFrame[prior];
    const order = pairs[prior];
    const rows = order.map(([s, t], k) => {
      const pair = i * order.length + k;
      const pos = 2 * pair;
      return [`S${s + 1} → T${t + 1}`, percent(field.weights[pair]),
        `(${format(field.pair_velocity[pos], 2)}, ${format(field.pair_velocity[pos + 1], 2)})`];
    });
    details.append(textElement("h4", `${priorNames[prior]} prior`),
      textElement("p", `V = ${format(field.variance[i])} · within ${format(field.within[i])} · between ${format(field.between[i])}`),
      table(["Pair", "Posterior", "Mean velocity (x, y)"], rows));
  }
}
function clearMap(id) {
  const canvas = $(id);
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

// 셋째 장면은 같은 좌표의 seed 평균 오차와 해당 시간의 held-out 통계를 연결한다.
function drawModels() {
  if (!state.revealed || !modelIndex) return;
  const { axis, times, metrics, color_max: limit } = modelIndex;
  const prior = state.prior;
  const i = state.point.iy * axis.length + state.point.ix;
  for (const objective of objectives) {
    if (errorFrame) {
      const values = errorFrame.errors[prior][objective];
      heatmap($(`map-${objective}`), axis, values, limit, state.point);
      $(`error-${objective}`).textContent = `선택점 ${format(values[i], 5)}`;
    } else {
      clearMap(`map-${objective}`);
      $(`error-${objective}`).textContent = "";
    }
  }
  overlapCurve($("overlap"), times, metrics[prior], state.time);
  const cfm = metrics[prior].cfm[state.time], oracle = metrics[prior].oracle[state.time];
  $("heldout").replaceChildren(table(["지표", "CFM", "Oracle"], [
    ["평균 제곱 오차", format(cfm.mean_error, 5), format(oracle.mean_error, 5)],
    ["Spearman ρ", format(cfm.spearman), format(oracle.spearman)],
    ["상위 20% overlap", percent(cfm.top20_overlap), percent(oracle.top20_overlap)]
  ]));
}
async function refreshModelFrame() {
  if (!modelIndex || !state.revealed) return;
  const time = state.time;
  errorFrame = null;
  drawModels();
  $("ml-status").textContent = "학습 오차 지도를 불러오는 중…";
  try {
    const frame = await loadFrame(modelPath + modelIndex.frames[time]);
    if (time !== state.time || !state.revealed) return;
    errorFrame = frame;
    drawModels();
    $("ml-status").textContent = `${modelIndex.seeds.length}개 seed의 평균 제곱 오차. 모든 prior·시점·모델에서 같은 색 범위를 사용한다.`;
  } catch (error) {
    if (time === state.time && state.revealed) $("ml-status").textContent = `학습 오차를 읽을 수 없다 (${error.message}).`;
  }
}
async function setTime(index) {
  state.time = index;
  fieldFrame = null;
  errorFrame = null;
  $("time").value = index;
  $("time-value").textContent = format(localIndex.times[index], 2);
  drawSamples();
  updatePointLabel();
  clearMap("delta");
  $("details").replaceChildren();
  $("variance-status").textContent = "해석적 속도장을 불러오는 중…";
  void refreshModelFrame();
  try {
    const frame = await loadFrame(localPath + localIndex.frames[index]);
    if (state.time !== index) return;
    fieldFrame = frame;
    drawLocal();
    $("variance-status").textContent = index === 0 || index === localIndex.times.length - 1 ? "끝점에서 두 prior의 V가 같으므로 ΔV는 0이다." : "";
  } catch (error) {
    if (state.time === index) $("variance-status").textContent = `속도장을 읽을 수 없다 (${error.message}).`;
  }
}
function selectPoint(point) {
  state.point = point;
  drawLocal();
  drawModels();
}
function bindSelection(id) {
  const canvas = $(id);
  canvas.addEventListener("click", event => {
    const point = hitPoint(canvas, event, localIndex.axis.length);
    if (point) selectPoint(point);
  });
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  canvas.addEventListener("keydown", event => {
    const direction = moves[event.key];
    if (!direction) return;
    event.preventDefault();
    const clip = v => Math.max(0, Math.min(localIndex.axis.length - 1, v));
    selectPoint({ ix: clip(state.point.ix + direction[0]), iy: clip(state.point.iy + direction[1]) });
  });
}

async function start() {
  try {
    [setup, localIndex] = await Promise.all([readJSON("./data/prior_comparison/setup.json"), readJSON(localPath + "index.json")]);
    const center = Math.floor(localIndex.axis.length / 2);
    state.point = { ix: center, iy: center };
    $("time").max = localIndex.times.length - 1;
    $("time").disabled = false;
    $("time").addEventListener("input", event => setTime(Number(event.target.value)));
    $("sample-status").textContent = `prior별 ${setup.samples.gaussian.x0.length}쌍의 endpoint 표본. t = 0은 prior, t = 1은 target이다.`;
    $("delta-low").textContent = `≤ −${format(localIndex.delta_limit, 2)}`;
    $("delta-high").textContent = `≥ +${format(localIndex.delta_limit, 2)}`;
    for (const [i, example] of localIndex.examples.entries()) {
      const button = textElement("button", i === 0 ? "ΔV < 0인 점" : "ΔV > 0인 점");
      button.type = "button";
      button.onclick = () => {
        state.point = { ix: example.ix, iy: example.iy };
        void setTime(example.time_index);
      };
      $("examples").append(button);
    }
    for (const id of ["delta", "map-cfm", "map-oracle"]) bindSelection(id);
    void setTime(0);
    let resize;
    window.addEventListener("resize", () => {
      cancelAnimationFrame(resize);
      resize = requestAnimationFrame(() => {
        drawSamples();
        drawLocal();
        drawModels();
      });
    });
  } catch (error) {
    $("sample-status").textContent = $("variance-status").textContent = `실험 데이터를 읽을 수 없다 (${error.message}).`;
    $("ml-status").textContent = "위치와 시간을 연결할 격자가 필요하다.";
    return;
  }
  try {
    modelIndex = await readJSON(modelPath + "index.json", true);
    if (!modelIndex) {
      $("ml-status").textContent = "MLP 결과 게시 대기 중. Colab에서 03_compare_learned_errors.ipynb를 실행해 결과를 게시하면 error map과 시간별 통계가 표시된다.";
      return;
    }
    if (["axis", "times"].some(key => modelIndex[key].length !== localIndex[key].length ||
        modelIndex[key].some((v, i) => Math.abs(v - localIndex[key][i]) > 1e-9))) {
      throw new Error("MLP와 variance의 격자 불일치");
    }
    $("error-high").textContent = `≥ ${format(modelIndex.color_max)}`;
    $("learning-controls").hidden = false;
    $("ml-status").textContent = "";
    $("model-prior").onchange = event => {
      state.prior = event.target.value;
      drawModels();
    };
    $("reveal").onclick = () => {
      state.revealed = !state.revealed;
      $("learning-results").hidden = !state.revealed;
      $("reveal").setAttribute("aria-expanded", String(state.revealed));
      $("reveal").textContent = state.revealed ? "학습 결과 숨기기" : "학습 결과 보기";
      if (state.revealed) void refreshModelFrame();
      else $("ml-status").textContent = "";
    };
  } catch (error) {
    $("ml-status").textContent = `MLP 결과를 읽을 수 없다 (${error.message}).`;
  }
}
void start();
