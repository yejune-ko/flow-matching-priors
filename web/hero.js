import { COLORS, FONT_FAMILY } from "./theme.js?v=asymmetric-targets-1";

// Actual saved endpoint samples, projected into three 2D time slices.
// Connecting segments depict the same independent linear interpolation as the first experiment.
export function drawHero(canvas, setup) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 1 || height < 1) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d"); ctx.scale(dpr, dpr);
  const cols = [.16, .5, .84].map(x => x * width), rows = [.285, .715].map(y => y * height);
  let scale = Math.min(width * .043, height * .064);
  const point = (samples, i, t, col, row) => {
    const a = samples.x0[i], b = samples.x1[i];
    return [col + (a[0] * (1 - t) + b[0] * t) * scale, row - (a[1] * (1 - t) + b[1] * t) * scale];
  };
  ctx.strokeStyle = COLORS.line; ctx.lineWidth = .8;
  for (const x of cols) {
    ctx.beginPath(); ctx.moveTo(x, 17); ctx.lineTo(x, height - 31); ctx.stroke();
  }
  ctx.setLineDash([2, 4]);
  for (const y of rows) { ctx.beginPath(); ctx.moveTo(5, y); ctx.lineTo(width - 5, y); ctx.stroke(); }
  ctx.setLineDash([]);
  if (setup) {
    const priors = ["gaussian", "gmm"];
    // 양 끝 표본에 맞춘 공통 축척을 사용하면 선형 보간한 중간 표본도 화면에 들어간다.
    for (const [row, prior] of priors.entries()) {
      const samples = setup.samples[prior];
      for (const [column, points] of [[0, samples.x0], [2, samples.x1]]) {
        for (const [x, y] of points) {
          const roomX = x < 0 ? cols[column] - 4 : width - cols[column] - 4;
          const roomY = y < 0 ? height - rows[row] - 24 : rows[row] - 5;
          scale = Math.min(scale, roomX / Math.abs(x), roomY / Math.abs(y));
        }
      }
    }
    priors.forEach((prior, row) => {
      const samples = setup.samples[prior], color = COLORS[prior];
      // A small subset of straight endpoint connections keeps the distributions legible.
      ctx.strokeStyle = color; ctx.globalAlpha = .10; ctx.lineWidth = .7;
      for (let i = 0; i < Math.min(400, samples.x0.length); i += 23) {
        ctx.beginPath(); ctx.moveTo(...point(samples, i, 0, cols[0], rows[row]));
        ctx.lineTo(...point(samples, i, 1, cols[2], rows[row])); ctx.stroke();
      }
      for (let k = 0; k < 3; k++) {
        ctx.globalAlpha = .70; ctx.fillStyle = color;
        for (let i = 0; i < samples.x0.length; i++) {
          const p = point(samples, i, k / 2, cols[k], rows[row]);
          ctx.beginPath(); ctx.arc(p[0], p[1], width < 400 ? 1.05 : 1.25, 0, Math.PI * 2); ctx.fill();
        }
      }
    });
  }
  ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `500 14px ${FONT_FAMILY}`;
  ["t = 0", "t = 0.5", "t = 1"].forEach((label, i) => { ctx.fillStyle = COLORS.muted; ctx.fillText(label, cols[i], height - 12); });
}
