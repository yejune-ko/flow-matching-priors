// Gaussian prior에서 출발한 X_t | target component의 단면을 시간축에 투영한다.
// 단면은 각 component covariance의 Mahalanobis 반경 1.45에 해당한다.
export function drawHero(canvas, setup) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  if (w < 1 || h < 1) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);

  const sx = w * .105, ex = w * .821, cy = h * .48;
  const scale = Math.min(w * .094, h * .216);
  // 2차원 위치와 시간을 사선 투영한다. 각 링의 가로 방향에도 x 성분이 남는다.
  const project = (t, x, y) => [
    sx + t * (ex - sx) + x * scale * .44 + y * scale * .13,
    cy + t * h * .05 - (y * .87 + x * .30) * scale
  ];
  const line = (a, b) => { ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); };
  // 기준 격자와 축은 실제 데이터 곡선 뒤에 배치한다.
  ctx.lineWidth = .65; ctx.strokeStyle = "rgba(186,225,210,.10)";
  for (let k = -3; k <= 3; k++) line(project(0, k, -2.7), project(1, k, -2.7));
  for (let k = 0; k <= 12; k++) line(project(k / 12, -3, -2.7), project(k / 12, 3, -2.7));
  if (!setup) return;

  const colors = ["240,169,132", "140,224,196"];
  const prior = setup.priors.gaussian;
  function ring(t, j, angle) {
    const a = 1 - t;
    const mean = prior.means[0], end = setup.target.means[j];
    const startCov = prior.covariances[0], endCov = setup.target.covariances[j];
    const s = Math.sqrt(a*a*startCov[0][0] + t*t*endCov[0][0]);
    const off = (a*a*startCov[1][0] + t*t*endCov[1][0]) / s;
    const sy = Math.sqrt(Math.max(0, a*a*startCov[1][1] + t*t*endCov[1][1] - off*off));
    const c = 1.45 * Math.cos(angle), d = 1.45 * Math.sin(angle);
    return project(t, a*mean[0] + t*end[0] + s*c, a*mean[1] + t*end[1] + off*c + sy*d);
  }
  function curve(steps, pointAt) {
    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      const point = pointAt(k / steps);
      if (k === 0) ctx.moveTo(...point); else ctx.lineTo(...point);
    }
  }
  for (const j of [0, 1]) {
    const rgb = colors[j];
    for (let k = 0; k < 42; k++) {
      ctx.strokeStyle = `rgba(${rgb},${.13 + .21 * (1 + Math.cos(k / 42 * 2 * Math.PI)) / 2})`;
      ctx.lineWidth = .8;
      curve(36, t => ring(t, j, k / 42 * Math.PI * 2)); ctx.stroke();
    }
    for (let k = 1; k <= 30; k++) {
      const t = k / 30;
      ctx.strokeStyle = `rgba(${rgb},${k === 30 ? .95 : .13 + t * .16})`;
      ctx.lineWidth = k === 30 ? 1.25 : .7;
      curve(78, u => ring(t, j, u * 2 * Math.PI)); ctx.stroke();
    }
  }
  ctx.strokeStyle = "rgba(202,239,222,.8)"; ctx.lineWidth = 1.2;
  curve(80, u => ring(0, 1, u * 2 * Math.PI)); ctx.stroke();
  // 기준선 아래에는 출발과 도착 시각만 표기한다.
  ctx.font = "12px ui-monospace, Consolas, monospace";
  ctx.fillStyle = "#b1cac7"; ctx.textAlign = "center";
  const floor = Math.min(h - 8, cy + h * .41);
  ctx.fillText("t = 0", sx, floor); ctx.fillText("t = 1", ex, floor);
}
