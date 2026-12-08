import { drawHero } from "./hero.js";
import { scatter } from "./plots.js";
import { createFieldScene } from "./field-scene.js";
import { createModelScene } from "./model-scene.js";

const byId = id => document.getElementById(id);
const scenes = {
  priors: ["두 prior의 분포 변화", "출발점과 도착점을 선형 보간한 400쌍의 표본이다. 두 패널은 같은 도착점을 공유한다."],
  field: ["위치별 velocity 분산", "지도에서 한 점을 선택해 두 prior의 분산과 component pair별 velocity를 비교한다."],
  model: ["같은 점에서의 학습 오차", "선택한 위치에서 모델의 예측과 exact velocity 사이의 제곱거리를 비교한다."]
};
const state = { scene: "priors", timeIndex: 6, time: .3, point: { ix: 29, iy: 27 },
  setup: null, localIndex: null, modelIndex: null, fieldFrame: null, errorFrame: null,
  loading: true, error: null };
const copy = (id, value) => { byId(id).textContent = value; };
let playing = false, timer, updateTimer, paintId, loadVersion = 0, pending;
const frames = new Map();

async function json(path, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!path.endsWith(".gz")) return response.json();
  const bytes = new Uint8Array(await response.arrayBuffer());
  // 호스팅 서버가 이미 Content-Encoding을 해제한 경우도 읽는다.
  if (bytes[0] !== 31 || bytes[1] !== 139) return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}

async function frame(path, signal) {
  if (frames.has(path)) return frames.get(path);
  const data = await json(path, signal);
  if (frames.size >= 8) frames.delete(frames.keys().next().value);
  frames.set(path, data);
  return data;
}

function redraw() {
  cancelAnimationFrame(paintId);
  paintId = requestAnimationFrame(() => {
    if (!state.setup) return;
    if (state.scene === "priors") {
      for (const [p, color] of [["gaussian","#137d77"],["gmm","#bd6240"]]) {
        const density = byId("contours").checked ? state.fieldFrame?.[p].density : null;
        scatter(byId("scatter-" + p), state.localIndex.axis, state.setup.samples[p], state.time, color, {density});
      }
    } else {
      panels[state.scene].render(state);
    }
  });
}

function stop() {
  clearTimeout(timer);
  playing = false;
  const button = byId("play");
  button.classList.remove("playing"); button.setAttribute("aria-label","시간 재생"); button.title = "시간 재생";
}

function scheduleNext() {
  clearTimeout(timer);
  if (!playing) return;
  if (state.timeIndex === state.localIndex.times.length - 1) { stop(); return; }
  timer = setTimeout(() => setTime(state.timeIndex + 1, true), 500);
}

function reloadFrames(delay = 0) {
  if (!state.localIndex) return;
  const version = ++loadVersion;
  pending?.abort(); clearTimeout(updateTimer); clearTimeout(timer);
  pending = new AbortController();
  const signal = pending.signal, i = state.timeIndex;
  const analytic = "./data/local_variance/" + state.localIndex.frames[i];
  const errorMap = "./data/learned_errors/" + state.modelIndex.frames[i];
  state.fieldFrame = frames.get(analytic) ?? null;
  state.errorFrame = frames.get(errorMap) ?? null;
  state.loading = !state.fieldFrame || (state.scene === "model" && !state.errorFrame);
  state.error = null; byId("app-status").hidden = true; redraw();
  updateTimer = setTimeout(async () => {
    try {
      const [field, model] = await Promise.all([
        frame(analytic, signal), state.scene === "model" ? frame(errorMap, signal) : Promise.resolve(null)
      ]);
      if (version !== loadVersion) return;
      if (field.time_index !== i || (model && Math.abs(model.time - state.time) > 1e-8)) throw new Error("시점 불일치");
      state.fieldFrame = field; state.errorFrame = model; state.loading = false;
      redraw(); scheduleNext();
    } catch (error) {
      if (signal.aborted || version !== loadVersion) return;
      state.loading = false; state.error = error.message; stop(); redraw();
      showError("시점 데이터를 불러오지 못했습니다.", () => reloadFrames());
    }
  }, delay);
}

function setTime(index, autoplay = false) {
  if (!state.localIndex) return;
  if (!autoplay) stop();
  state.timeIndex = Math.max(0, Math.min(state.localIndex.times.length-1, index));
  state.time = state.localIndex.times[state.timeIndex];
  const input = byId("time-slider");
  input.value = state.timeIndex;
  input.style.setProperty("--progress", 100 * state.timeIndex / Number(input.max) + "%");
  input.setAttribute("aria-valuetext", state.time.toFixed(2));
  copy("time-value", state.time.toFixed(2));
  reloadFrames(autoplay ? 0 : 30);
}

function setPoint(point) {
  if (!state.localIndex) return;
  const clip = value => Math.max(0,Math.min(state.localIndex.axis.length-1,Math.round(value)));
  state.point = {ix:clip(point.ix),iy:clip(point.iy)}; redraw();
}

function selectScene(scene, focus = false) {
  state.scene = Object.hasOwn(scenes, scene) ? scene : "priors";
  stop();
  for (const tab of tabs) {
    const active = tab.dataset.scene === state.scene;
    tab.setAttribute("aria-selected", String(active)); tab.tabIndex = active ? 0 : -1;
    byId("scene-" + tab.dataset.scene).hidden = !active;
    if (active && focus) tab.focus({preventScroll:true});
  }
  copy("scene-title", scenes[state.scene][0]); copy("scene-description", scenes[state.scene][1]);
  reloadFrames();
}
function openScene(scene) {
  if (location.hash !== "#" + scene) history.pushState(null,"","#"+scene);
  selectScene(scene, true);
  byId("workspace").scrollIntoView({block:"start",behavior:"instant"});
}
const controls = {setTime,setPoint,setSelection(i,p){setPoint(p);setTime(i);},
  openModel(){openScene("model");},invalidate:redraw};
const panels = {field:createFieldScene(byId("scene-field"),controls),model:createModelScene(byId("scene-model"),controls)};
const tabs = [...document.querySelectorAll("[role=tab]")];
tabs.forEach((tab,i) => {
  tab.addEventListener("click",() => {
    if (location.hash !== "#" + tab.dataset.scene) history.pushState(null,"","#"+tab.dataset.scene);
    selectScene(tab.dataset.scene);
  });
  tab.addEventListener("keydown", event => {
    let j;
    if (event.key === "ArrowRight") j=(i+1)%tabs.length;
    else if(event.key==="ArrowLeft") j=(i+tabs.length-1)%tabs.length;
    else if(event.key==="Home") j=0;
    else if(event.key==="End") j=tabs.length-1;
    else return;
    event.preventDefault(); tabs[j].focus(); tabs[j].click();
  });
});
window.addEventListener("hashchange",() => selectScene(location.hash.slice(1)));
byId("to-field").addEventListener("click",()=>openScene("field"));
byId("time-slider").addEventListener("input",e=>setTime(Number(e.target.value)));
byId("contours").addEventListener("change",redraw);
byId("play").addEventListener("click",() => {
  if (playing) {stop();return;}
  playing = true; const b = byId("play"); b.classList.add("playing");
  b.setAttribute("aria-label","시간 정지");b.title="시간 정지";
  if (state.timeIndex === state.localIndex.times.length-1) setTime(0,true);
  else if (!state.loading) scheduleNext();
});
document.addEventListener("visibilitychange",()=>{if(document.hidden) stop();});

const dialog = byId("settings");
byId("settings-open").addEventListener("click",()=>{stop();dialog.showModal();});
dialog.addEventListener("click",e=>{
  const r=dialog.getBoundingClientRect();
  if(e.target===dialog && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)) dialog.close();
});
function showSettings() {
  const {setup,modelIndex} = state;
  const fmt = arr => arr.map(v=>"("+v.join(", ")+")").join(" · ");
  const rows = [
    ["Gaussian prior","𝒩(0, I)"],
    ["GMM prior","중심 "+fmt(setup.priors.gmm.means)+" · 가중치 "+setup.priors.gmm.weights.join(", ")],
    ["Target GMM","중심 "+fmt(setup.target.means)+" · 두 prior가 동일한 target을 사용한다."],
    ["Endpoint 표본",`prior별 ${setup.pairs_per_prior.toLocaleString()}쌍 · 출발점과 도착점은 독립`],
    ["MLP",`3 → 128 → 128 → 128 → 2 · SiLU · ${modelIndex.epochs} epochs · ${modelIndex.seeds.length} seeds`],
    ["학습 목표","CFM은 endpoint 차이 U, oracle baseline은 exact velocity v*를 학습한다."],
    ["Held-out",`prior별 ${modelIndex.holdout_size.toLocaleString()}쌍 · 학습 표본과 분리`]
  ];
  const dl=document.createElement("dl"); dl.className="setup-list";
  for (const [k,v] of rows) {const row=document.createElement("div"), dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=k;dd.textContent=v;row.append(dt,dd);dl.append(row);}
  byId("settings-data").replaceChildren(dl);
}

function showError(message,retry) {
  const box=byId("app-status"), b=document.createElement("button");
  b.className="button";b.type="button";b.textContent="다시 시도";b.onclick=retry;
  box.hidden=false;box.replaceChildren(document.createTextNode(message+" "),b);
}

async function init() {
  try {
    const [setup,localIndex,modelIndex] = await Promise.all([
      json("./data/prior_comparison/setup.json"),json("./data/local_variance/index.json"),json("./data/learned_errors/index.json")
    ]);
    if (["axis","times"].some(k=>JSON.stringify(localIndex[k])!==JSON.stringify(modelIndex[k]))) throw new Error("격자 불일치");
    Object.assign(state,{setup,localIndex,modelIndex});
    state.point={ix:localIndex.examples[1].ix,iy:localIndex.examples[1].iy};
    byId("time-slider").max=localIndex.times.length-1; byId("time-slider").disabled=false;byId("play").disabled=false;
    showSettings();
    byId("settings-open").disabled = false;
    drawHero(byId("hero-flow"), setup);
    selectScene(location.hash.slice(1));setTime(state.timeIndex);
  } catch {showError("실험 데이터를 불러오지 못했습니다.",init);}
}
let sizeTimer;
window.addEventListener("resize",()=>{cancelAnimationFrame(sizeTimer);sizeTimer=requestAnimationFrame(()=>{drawHero(byId("hero-flow"),state.setup); redraw();});});
init();
