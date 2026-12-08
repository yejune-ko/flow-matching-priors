const priorNames = { gaussian: "Gaussian prior", gmm: "GMM prior" };
const priorKeys = Object.keys(priorNames);
const targetColors = ["#4665a5", "#bc642f"];
const sectionStyles = `
.section-content {display:grid;gap:20px;color:#172635}
.section-content h2,.section-content h3,.section-content h4,.section-content p {margin:0}
.section-content .section-lead {display:grid;gap:7px}
.section-content h2 {font-size:clamp(1.35rem,2.5vw,1.9rem);line-height:1.35;letter-spacing:-.035em}
.section-content h3 {font-size:1.12rem;line-height:1.45}
.section-content h4 {font-size:1rem}
.section-content p {line-height:1.65;word-break:keep-all}
.section-note {color:#526172;font-size:.94rem}
.section-card {border:1px solid #dce1e8;border-radius:14px;background:#fff;padding:clamp(14px,2vw,25px);display:grid;gap:16px;min-width:0}
.section-two {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.section-content .section-chart {margin:0;min-width:0}
.section-chart figcaption {font-weight:700;font-size:.97rem;margin-bottom:6px}
.section-chart canvas {width:100%;max-width:370px;aspect-ratio:1/1;display:block;margin:0 auto}
.section-control {display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 14px;background:#f5f5fa;border-radius:9px}
.section-control label,.section-control output {font-weight:650}
.section-control input {flex:1;min-width:110px;accent-color:#6556bc}
.section-control output {font-variant-numeric:tabular-nums;min-width:60px;text-align:right}
.section-legend {display:flex;gap:16px;align-items:center;flex-wrap:wrap;color:#4d596a;font-size:.9rem}
.section-legend span {display:inline-flex;align-items:center;gap:6px}
.section-symbol {display:inline-block;width:9px;height:9px;border-radius:50%;background:#4665a5}
.section-symbol.second {border-radius:0;background:#bc642f}
.section-table-wrap {overflow-x:auto}
.section-table {width:100%;border-collapse:collapse;font-size:.93rem;font-variant-numeric:tabular-nums;text-align:left}
.section-table th,.section-table td {padding:10px 8px;border-bottom:1px solid #e2e6eb;text-align:left;white-space:nowrap}
.section-table th {color:#495869;font-weight:650}
.section-formula {padding:10px 14px;background:#f4f6fa;color:#273450;line-height:1.7;border-radius:8px;font-variant-numeric:tabular-nums}
.section-case {align-content:start;gap:9px}
.section-case dl {display:flex;flex-wrap:wrap;gap:12px 24px;margin:8px 0;font-variant-numeric:tabular-nums}
.section-case dt {font-size:.87rem;color:#536173}
.section-case dd {font-weight:650;margin:2px 0 0;font-size:1.1rem}
.section-explore {justify-self:start;appearance:none;border:1px solid #cfc9e7;background:#f6f4fd;color:#483c91;border-radius:7px;font:inherit;font-size:.9rem;font-weight:650;padding:7px 13px;cursor:pointer}
.section-explore:hover {background:#eae7fa}
.section-explore:focus-visible,.section-control input:focus-visible {outline:3px solid #6556bc;outline-offset:2px}
@media(max-width:650px){.section-two {grid-template-columns:1fr}.section-card {gap:12px}.section-chart canvas {max-width:340px}.section-table th,.section-table td {padding:8px 7px}}
`;

function nearestIndex(values, target) {
  let selected = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i] - target) < Math.abs(values[selected] - target)) selected = i;
  }
  return selected;
}

function drawSamples(canvas, samples, axis, t) {
  const size = Math.round(canvas.getBoundingClientRect().width);
  if (!size) return;
  const ratio = window.devicePixelRatio || 1;
  const side = Math.round(size * ratio);
  if (canvas.width !== side || canvas.height !== side) {
    canvas.width = side;
    canvas.height = side;
  }
  const context = canvas.getContext("2d");
  context.setTransform(side / size, 0, 0, side / size, 0, 0);
  context.clearRect(0, 0, size, size);
  const left = 32;
  const top = 14;
  const plot = size - left - 15;
  const min = axis[0];
  const max = axis[axis.length - 1];
  const xPixel = x => left + (x - min) / (max - min) * plot;
  const yPixel = y => top + (max - y) / (max - min) * plot;
  context.fillStyle = "#f8f9fc";
  context.fillRect(left, top, plot, plot);
  context.font = '12px system-ui, sans-serif';
  context.fillStyle = "#536173";
  for (const value of [-4, -2, 0, 2, 4]) {
    const x = xPixel(value);
    const y = yPixel(value);
    context.strokeStyle = value === 0 ? "#abb6c6" : "#e1e5ec";
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, top + plot);
    context.moveTo(left, y);
    context.lineTo(left + plot, y);
    context.stroke();
    context.textAlign = "center";
    context.fillText(String(value), x, top + plot + 16);
    context.textAlign = "right";
    context.fillText(String(value), left - 6, y + 4);
  }
  context.save();
  context.beginPath();
  context.rect(left, top, plot, plot);
  context.clip();
  context.globalAlpha = 0.7;
  const count = samples.x0.length / 2;
  for (let i = 0; i < count; i++) {
    const pos = i * 2;
    const px = xPixel(samples.x0[pos] + t * (samples.x1[pos] - samples.x0[pos]));
    const py = yPixel(samples.x0[pos + 1] + t * (samples.x1[pos + 1] - samples.x0[pos + 1]));
    const target = Number(samples.target_id[i]);
    context.fillStyle = targetColors[target];
    if (target === 1) {
      context.fillRect(px - 1.6, py - 1.6, 3.2, 3.2);
    } else {
      context.beginPath();
      context.arc(px, py, 1.9, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();
}

function parameterRows(config) {
  const distributions = [
    [priorNames.gaussian, config.priors.gaussian],
    [priorNames.gmm, config.priors.gmm],
    ["공통 target", config.target],
  ];
  return distributions.map(([label, parts]) => `<tr>
    <th scope="row">${label}</th>
    <td>${parts.map(({ weight }) => weight).join(" / ")}</td>
    <td>${parts.map(({ mean }) => "(" + mean.join(", ") + ")").join(" / ")}</td>
    <td>${parts.map(({ variance }) => "(" + variance.join(", ") + ")").join(" / ")}</td>
  </tr>`).join("");
}

function mountSetup(experiment, container) {
  const count = experiment.samples.gaussian.x0.length / 2;
  container.innerHTML = `<div class="section-content">
    <div class="section-lead"><h2>실험 설정</h2><p class="section-note">두 prior의 평균은 (0, 0), 전체 공분산은 단위행렬이다. 두 실험은 같은 target 분포를 사용한다.</p></div>
    <section class="section-card">
      <h3>출발점에서 도착점까지</h3>
      <p class="section-note">각 그림은 독립적으로 짝지은 출발점과 도착점 ${count}쌍을 표시한다. 시간에 따라 각 표본이 두 점 사이의 직선을 따라 움직인다.</p>
      <div class="section-control"><label for="section-sample-time">보간 시간</label><input id="section-sample-time" type="range" min="0" max="${experiment.times.length - 1}" step="1" value="0"><output for="section-sample-time"></output></div>
      <div class="section-two">${priorKeys.map(prior => `<figure class="section-chart"><figcaption>${priorNames[prior]}</figcaption><canvas data-prior="${prior}" role="img" aria-label="${priorNames[prior]} 표본 산점도"></canvas></figure>`).join("")}</div>
      <div class="section-legend"><span><i class="section-symbol" aria-hidden="true"></i>왼쪽 아래 target</span><span><i class="section-symbol second" aria-hidden="true"></i>오른쪽 위 target</span></div>
    </section>
    <section class="section-card">
      <h3>분포와 보간식</h3>
      <p class="section-note">시드 ${experiment.config.seed}로 prior별 ${experiment.config.samples_per_prior.toLocaleString("ko-KR")}쌍을 추출한다. 출발점 X₀와 도착점 X₁은 독립이며 시간 t는 [0, 1]의 균일분포에서 추출한다.</p>
      <div class="section-formula">위치 Xₜ = (1 − t) X₀ + t X₁ &nbsp; · &nbsp; 표본 속도 U = X₁ − X₀</div>
      <div class="section-table-wrap"><table class="section-table" aria-label="분포의 성분 모수"><thead><tr><th>분포</th><th>혼합비</th><th>성분 평균 (x, y)</th><th>성분 분산 (x, y)</th></tr></thead><tbody>${parameterRows(experiment.config)}</tbody></table></div>
    </section>
  </div>`;
  const slider = container.querySelector("input");
  const output = container.querySelector("output");
  const canvases = [...container.querySelectorAll("canvas")];
  function refresh() {
    const t = experiment.times[Number(slider.value)];
    output.value = "t = " + t.toFixed(2);
    slider.setAttribute("aria-valuetext", output.value);
    for (const canvas of canvases) {
      const prior = canvas.dataset.prior;
      canvas.setAttribute("aria-label", `${priorNames[prior]}, t = ${t.toFixed(2)}의 출발·도착 보간 표본 ${count}개`);
      drawSamples(canvas, experiment.samples[prior], experiment.axis, t);
    }
  }
  slider.addEventListener("input", refresh);
  const observer = new ResizeObserver(refresh);
  canvases.forEach(canvas => observer.observe(canvas));
  refresh();
  return refresh;
}

function mountResults(experiment, container, onExplore) {
  // Coordinates match stored grid cells so the table and map inspect the same locations.
  const positions = [
    { t: 0.3, x: -1.25, y: -0.625 },
    { t: 0.3, x: -0.375, y: -0.625 },
  ];
  const locations = positions.map(({ t, x, y }) => ({
    timeIndex: nearestIndex(experiment.times, t),
    ix: nearestIndex(experiment.axis, x),
    iy: nearestIndex(experiment.axis, y),
    metric: "variance",
  }));
  const checks = experiment.checks.priors;
  const observed = priorKeys.map(prior => {
    const record = checks[prior];
    return `<tr><th scope="row">${priorNames[prior]}</th><td>${record.samples.toLocaleString("ko-KR")}</td><td>${record.mean_squared_residual.toFixed(4)}</td><td>${record.mean_exact_variance.toFixed(4)}</td><td>${record.variance_gap.mean.toFixed(4)}</td><td>${record.variance_gap.standard_error.toFixed(4)}</td></tr>`;
  }).join("");
  const cases = locations.map(({ timeIndex, ix, iy }, i) => {
    const label = `(x, y) = (${experiment.axis[ix]}, ${experiment.axis[iy]})`;
    const offset = iy * experiment.axis.length + ix;
    const metrics = priorKeys.map(prior => {
      const value = experiment.field(prior, timeIndex, "variance")[offset];
      return `<div><dt>${priorNames[prior]}</dt><dd>${value.toFixed(3)}</dd></div>`;
    }).join("");
    return `<article class="section-card section-case"><h4>${label}</h4><p class="section-note">t = ${experiment.times[timeIndex].toFixed(2)} · 전체 조건부 분산</p><dl>${metrics}</dl><button class="section-explore" type="button" data-case="${i}" aria-label="${label}의 분산 지도 열기">지도에서 보기</button></article>`;
  }).join("");
  container.innerHTML = `<div class="section-content">
    <div class="section-lead"><h2>검증과 관찰</h2><p class="section-note">표본에서 측정한 속도 잔차와 정확한 조건부 분산을 비교한다.</p></div>
    <section class="section-card"><h3>표본으로 검증한 조건부 분산</h3>
      <p class="section-note">제곱 잔차는 개별 속도 U와 같은 위치·시간의 정확한 평균 속도 v* 사이의 거리 제곱이다. 차이는 평균 제곱 잔차에서 평균 조건부 분산을 뺀 값이다.</p>
      <div class="section-table-wrap"><table class="section-table" aria-label="표본 검증 결과"><thead><tr><th>출발 분포</th><th>표본 수</th><th>평균 제곱 잔차</th><th>평균 조건부 분산</th><th>차이</th><th>차이의 표준오차</th></tr></thead><tbody>${observed}</tbody></table></div>
    </section>
    <section><div class="section-lead"><h3>위치에 따라 달라지는 분산</h3><p class="section-note">같은 시점과 같은 높이에서 가로 위치를 옮기면 두 prior의 분산 순서가 바뀐다.</p></div></section>
    <div class="section-two">${cases}</div>
    <section class="section-card"><h3>MLP 학습 오차</h3><p class="section-note">이 시연은 01~03의 Colab 결과를 표시한다. MLP의 예측 오차는 04에서 모델을 학습한 뒤 05에서 평가한다.</p></section>
  </div>`;
  container.querySelectorAll("[data-case]").forEach(button => {
    button.addEventListener("click", () => onExplore(locations[Number(button.dataset.case)]));
  });
}

export function mountSections(experiment, { setup, results, onExplore }) {
  if (!document.getElementById("sections-styles")) {
    const style = document.createElement("style");
    style.id = "sections-styles";
    style.textContent = sectionStyles;
    document.head.append(style);
  }
  const refresh = mountSetup(experiment, setup);
  mountResults(experiment, results, onExplore);
  return { refresh };
}
