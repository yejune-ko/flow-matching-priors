import { heatmap, hitPoint, pairVectors } from "./plots.js";

const PRIORS = ["gaussian", "gmm"];
const NAME = { gaussian: "Gaussian", gmm: "GMM" };
const COLOR = { gaussian: "#3957ed", gmm: "#ed765e" };
const METRICS = {
  delta: "분산 비교 · ΔV", variance: "전체 분산 · Total", between: "Pair 사이의 분산 · Between",
  within: "Pair 내부의 분산 · Within", target_entropy: "Target posterior entropy", density: "밀도와 marginal velocity",
};
const METRIC_NAMES = {
  delta: "Total variance", variance: "Total variance", between: "Between-pair variance",
  within: "Within-pair variance", target_entropy: "Target entropy · nats", density: "Probability density",
};
function num(value, digits = 3) { return (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toFixed(digits).replace(/^-/, "−"); }
function signed(value) { return (value > 0.0005 ? "+" : "") + num(value); }
function percent(value) {
  if (value === 0) return "0%";
  if (value < 0.001) return "<0.1%";
  if (value > 0.999 && value < 1) return ">99.9%";
  return (value * 100).toFixed(1) + "%";
}
function pairMarkup(prior) {
  return `<section class="field-pair" data-pair="${prior}">
    <h4><i class="field-dot ${prior}" aria-hidden="true"></i>${NAME[prior]} prior</h4>
    <div class="field-pair-content">
      <canvas class="field-vector" role="img" aria-label="${NAME[prior]} component pair별 평균 velocity와 marginal velocity"></canvas>
      <div class="field-table-wrap"><table><caption class="field-sr-only">${NAME[prior]} component pair의 posterior와 평균 velocity</caption>
        <thead><tr><th scope="col">Source / Target</th><th scope="col">Posterior</th><th scope="col">Velocity (x, y)</th></tr></thead><tbody></tbody>
        <tfoot><tr><th scope="row" colspan="2">Marginal v*</th><td></td></tr></tfoot></table></div>
    </div></section>`;
}
function mapMarkup(key) {
  const title = key === "delta" ? "두 prior의 차이" : NAME[key] + " prior";
  return `<figure class="field-map" data-map="${key}">
    <figcaption><strong>${key === "delta" ? '<span class="field-delta-symbol" aria-hidden="true">Δ</span>' : `<i class="field-dot ${key}" aria-hidden="true"></i>`}${title}</strong>
      <span class="field-map-measure">${key === "delta" ? "GMM − Gaussian" : "Total variance"}</span></figcaption>
    <canvas tabindex="0" role="group" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" aria-label="${title} 지도. 클릭하거나 방향키로 격자점을 선택한다."></canvas>
    <div class="field-scale${key === "delta" ? " is-signed" : ""}" aria-label="색상 범위"><span data-scale="lo">0</span><i aria-hidden="true"></i><span data-scale="hi"></span></div>
  </figure>`;
}
function valuesAt(frame, index, pointIndex, prior) {
  const values = frame[prior], order = index.pair_order[prior];
  const pairs = order.map(([source, target], k) => {
    const i = pointIndex * order.length + k;
    return { label: `S${source + 1} / T${target + 1}`, velocity: [values.pair_velocity[2*i], values.pair_velocity[2*i+1]], weight: values.weights[i], color: COLOR[prior] };
  });
  return { pairs, mean: [values.velocity[2*pointIndex], values.velocity[2*pointIndex+1]], variance: values.variance[pointIndex], within: values.within[pointIndex], between: values.between[pointIndex] };
}
function fillPairRows(body, pairs) {
  body.replaceChildren(...pairs.map(pair => {
    const row = document.createElement("tr"), title = document.createElement("th");
    title.scope = "row"; title.textContent = pair.label; row.append(title);
    const posterior = row.insertCell(), bar = document.createElement("span");
    bar.className = "field-posterior-bar"; bar.style.setProperty("--weight", `${100*pair.weight}%`); bar.setAttribute("aria-hidden", "true");
    posterior.append(bar, document.createTextNode(percent(pair.weight)));
    row.insertCell().textContent = `(${num(pair.velocity[0],2)}, ${num(pair.velocity[1],2)})`;
    return row;
  }));
}

export function createFieldScene(host, controls) {
  host.innerHTML = `<div class="field-tools">
      <label class="field-select"><span>지도에서 볼 지표</span><select>${Object.entries(METRICS).map(([key,label])=>`<option value="${key}">${label}</option>`).join("")}</select></label>
      <label class="field-toggle switch-label"><input type="checkbox" checked><span class="switch" aria-hidden="true"></span>밀도 등고선</label>
      <div class="field-examples" role="group" aria-label="분산 차이의 예시점"><span>두 위치 비교</span><button type="button" data-example="0" aria-pressed="false">ΔV &lt; 0</button><button type="button" data-example="1" aria-pressed="false">ΔV &gt; 0</button></div>
    </div>
    <div class="field-stage" aria-busy="true"><p class="field-loading" role="status">지도를 불러오는 중…</p>
      <div class="field-body" hidden>
        <div class="field-maps">${PRIORS.map(mapMarkup).join("")}${mapMarkup("delta")}</div>
        <div class="field-map-foot"><p class="field-map-instruction">지도를 클릭해 한 점을 살펴보세요. 방향키로도 이동할 수 있습니다.</p><p class="field-map-key"><span class="field-key-level">밀도 10% 등고선</span></p></div>
        <p class="field-scale-note"></p>
        <section class="field-inspector" aria-labelledby="field-point-heading">
          <div class="field-point-copy"><span class="field-overline">SELECTED POSITION</span><h3 id="field-point-heading">같은 위치, 다른 불확실성</h3><output class="field-coords"></output><p class="field-reading"></p><button type="button" class="field-next button">이 점의 학습 오차 보기</button></div>
          <div class="field-delta-value"><span>ΔV = V<sub>GMM</sub> − V<sub>Gaussian</sub></span><output></output><span class="field-delta-caption">선택한 점의 전체 분산 차이</span></div>
          <div class="field-table-wrap"><table class="field-stat-table"><caption class="field-sr-only">선택한 점에서 prior별 분산 분해</caption><thead><tr><th scope="col">분산</th><th scope="col"><i class="field-dot gaussian" aria-hidden="true"></i>Gaussian</th><th scope="col"><i class="field-dot gmm" aria-hidden="true"></i>GMM</th></tr></thead>
            <tbody>${[["variance","전체"],["within","Pair 내부"],["between","Pair 사이"]].map(([key,label])=>`<tr data-stat="${key}"><th scope="row">${label}</th><td></td><td></td></tr>`).join("")}</tbody>
          </table><p class="field-decomposition">Total = Within-pair + Between-pair</p></div>
        </section>
        <details class="field-pairs"><summary><span><strong>이 점을 지나는 velocity의 구성</strong><span>Component pair의 posterior와 평균 속도</span></span><span class="field-expand" aria-hidden="true">+</span></summary>
          <div class="field-pairs-inner"><p class="field-pair-description">각 source 성분 S와 target 성분 T의 조합마다 평균 속도가 다릅니다. 색 화살표는 pair별 평균 속도, 검은 화살표는 이를 posterior로 가중 평균한 marginal velocity입니다.</p><div class="field-pair-grid">${PRIORS.map(pairMarkup).join("")}</div><p class="field-pair-note">화살표의 진하기와 두께는 posterior를 반영합니다. 두 벡터 지도는 같은 축 범위를 사용합니다.</p></div>
        </details>
      </div>
    </div>`;
  const find = selector => host.querySelector(selector), select = find("select"), levels = find(".field-toggle input");
  const maps = new Map([...host.querySelectorAll("[data-map]")].map(node => [node.dataset.map,{node,canvas:node.querySelector("canvas")}]));
  let current, hasContent = false, ready = false;
  const moves = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};
  for (const {canvas} of maps.values()) {
    canvas.addEventListener("click", event => {if (!ready) return; const point=hitPoint(canvas,event,current.localIndex.axis.length); if(point) controls.setPoint(point);});
    canvas.addEventListener("keydown", event => {
      if(!ready||!moves[event.key]) return;
      event.preventDefault(); const [dx,dy]=moves[event.key], clamp=value=>Math.max(0,Math.min(current.localIndex.axis.length-1,value));
      controls.setPoint({ix:clamp(current.point.ix+dx),iy:clamp(current.point.iy+dy)});
    });
  }
  for (const button of host.querySelectorAll("[data-example]")) button.addEventListener("click",()=>{
    const example=current?.localIndex?.examples[Number(button.dataset.example)];
    if(example){select.value="delta";controls.setSelection(example.time_index,{ix:example.ix,iy:example.iy});}
  });
  select.addEventListener("change",()=>controls.invalidate());
  levels.addEventListener("change",()=>controls.invalidate());
  find(".field-next").addEventListener("click",()=>controls.openModel());
  find(".field-pairs").addEventListener("toggle",()=>controls.invalidate());

  function render(ctx) {
    current=ctx;
    const {localIndex:index,fieldFrame:frame,point}=ctx;
    ready=Boolean(index&&frame&&frame.time_index===ctx.timeIndex);
    find(".field-stage").setAttribute("aria-busy",String(!ready)); find(".field-loading").hidden=ready;
    find(".field-body").inert=!ready; find(".field-body").hidden=!ready&&!hasContent;
    if(!ready){find(".field-loading").textContent=ctx.error?"이 시점의 지도를 불러오지 못했습니다.":"해당 시점의 지도를 불러오는 중…";return;}
    hasContent=true;
    const metric=select.value,isComparison=metric==="delta",valueMetric=isComparison?"variance":metric;
    const i=point.iy*index.axis.length+point.ix;
    const limit=metric==="target_entropy"?Math.log(2):Math.max(...frame.gaussian[valueMetric],...frame.gmm[valueMetric]);
    const contours=levels.checked?PRIORS.map(prior=>({values:frame[prior].density,color:COLOR[prior],dashed:prior==="gmm"})):[];
    find(".field-maps").classList.toggle("is-paired",!isComparison);
    for(const [key,{node,canvas}] of maps){
      node.hidden=key==="delta"&&!isComparison; if(node.hidden) continue;
      const isDelta=key==="delta",mapLimit=isDelta?index.delta_limit:limit;
      node.querySelector(".field-map-measure").textContent=isDelta?"GMM − Gaussian":METRIC_NAMES[metric];
      heatmap(canvas,index.axis,isDelta?frame.delta:frame[key][valueMetric],{
        limit:mapLimit,point,diverging:isDelta,color:COLOR.gaussian,
        contours:isDelta?contours:contours.filter(c=>c.values===frame[key].density),
        vectors:metric==="density"&&!isDelta?frame[key].velocity:undefined,
      });
      node.querySelector('[data-scale="lo"]').textContent=isDelta?"≤ −"+num(mapLimit,2):"0";
      node.querySelector('[data-scale="hi"]').textContent=(isDelta?"≥ +":"")+num(mapLimit,2);
    }
    find(".field-key-level").hidden=!levels.checked;
    find(".field-key-level").textContent=isComparison?"최대 밀도 10% 등고선 · 실선 Gaussian / 점선 GMM":"각 prior 최대 밀도의 10% 등고선";
    find(".field-scale-note").textContent=isComparison
      ?"왼쪽 두 지도는 같은 색상 범위를 사용합니다. ΔV의 파랑은 GMM 분산이 더 작은 곳, 코랄은 더 큰 곳입니다. ΔV 색상은 표시 범위 밖에서 포화되며 수치는 그대로 유지됩니다."
      :metric==="target_entropy"?"두 지도는 같은 색상 범위를 사용합니다. Entropy가 클수록 두 target 성분의 posterior가 비슷합니다."
      :metric==="density"?"두 지도는 같은 밀도 범위를 사용합니다. 검은 화살표는 각 위치의 marginal velocity를 나타냅니다."
      :"두 지도는 현재 시점에서 같은 색상 범위를 사용합니다. 색이 진할수록 분산이 큽니다.";
    for(const button of host.querySelectorAll("[data-example]")){
      const e=index.examples[Number(button.dataset.example)];
      button.setAttribute("aria-pressed",String(e.time_index===ctx.timeIndex&&e.ix===point.ix&&e.iy===point.iy));
    }
    find(".field-coords").textContent=`x = (${num(index.axis[point.ix])}, ${num(index.axis[point.iy])}) · t = ${num(ctx.time,2)}`;
    const delta=frame.delta[i],deltaEl=find(".field-delta-value output");
    deltaEl.textContent=signed(delta); deltaEl.dataset.sign=Math.abs(delta)<.0005?"zero":delta>0?"positive":"negative";
    find(".field-reading").textContent=Math.abs(delta)<.0005?"이 점에서는 두 prior의 전체 속도 분산이 표시 정밀도 내에서 같습니다.":`이 점에서는 ${delta>0?"GMM":"Gaussian"} prior의 속도 분산이 더 큽니다.`;
    const details=Object.fromEntries(PRIORS.map(prior=>[prior,valuesAt(frame,index,i,prior)]));
    for(const row of host.querySelectorAll("[data-stat]")) PRIORS.forEach((prior,k)=>{row.cells[k+1].textContent=num(details[prior][row.dataset.stat]);});
    const velocityLimit=Math.max(.1,...PRIORS.flatMap(prior=>details[prior].pairs.flatMap(pair=>pair.velocity.map(Math.abs))));
    for(const prior of PRIORS){
      const panel=find(`[data-pair="${prior}"]`),{pairs,mean}=details[prior];
      pairVectors(panel.querySelector("canvas"),pairs.map(({velocity,weight,color})=>({velocity,weight,color})),{mean,limit:velocityLimit,color:COLOR[prior]});
      fillPairRows(panel.querySelector("tbody"),pairs);
      panel.querySelector("tfoot td").textContent=`(${num(mean[0],2)}, ${num(mean[1],2)})`;
    }
  }
  return {render};
}
