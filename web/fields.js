export const heatColors = [
  "#152744", "#21496f", "#216977", "#248b85", "#69b29a", "#d1d187", "#f7db81",
];

export const pairColors = ["#007b84", "#c15827", "#5b59aa", "#aa4175"];

const font = '12px "Inter", "Malgun Gothic", sans-serif';
const ink = "#445168";
const lastRaster = new WeakMap();
const lookup = new Uint8ClampedArray(256 * 4);
const stops = heatColors.map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));

for (let i = 0; i < 256; i += 1) {
  const t = i / 255 * (stops.length - 1);
  const lo = Math.min(Math.floor(t), stops.length - 2);
  for (let c = 0; c < 3; c += 1) {
    lookup[i * 4 + c] = stops[lo][c] + (t - lo) * (stops[lo + 1][c] - stops[lo][c]);
  }
  lookup[i * 4 + 3] = 255;
}

function surface(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 2 || height < 2) return null;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(width * dpr);
  const h = Math.round(height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = font;
  return { ctx, width, height };
}

function plotBox(width, height) {
  const size = Math.max(1, Math.min(width - 45, height - 34));
  const left = (width - size - 45) / 2 + 33;
  const top = (height - size - 34) / 2 + 8;
  return { left, top, size };
}

function rasterize(canvas, experiment, prior, ti, metric) {
  const previous = lastRaster.get(canvas);
  if (previous && previous.experiment === experiment && previous.prior === prior
      && previous.ti === ti && previous.metric === metric) return previous.raster;
  const n = experiment.axis.length;
  const raster = previous?.raster || document.createElement("canvas");
  raster.width = raster.height = n;
  const ctx = raster.getContext("2d");
  const pixels = ctx.createImageData(n, n);
  const field = experiment.field(prior, ti, metric);
  const [min, max] = experiment.grid.shared_limits[metric];
  for (let iy = 0; iy < n; iy += 1) {
    for (let ix = 0; ix < n; ix += 1) {
      const value = field[iy * n + ix];
      const ratio = max > min ? (value - min) / (max - min) : 0;
      const color = Math.min(255, Math.max(0, Math.round(ratio * 255))) * 4;
      const target = ((n - 1 - iy) * n + ix) * 4;
      for (let c = 0; c < 4; c += 1) pixels.data[target + c] = lookup[color + c];
    }
  }
  ctx.putImageData(pixels, 0, 0);
  lastRaster.set(canvas, { experiment, prior, ti, metric, raster });
  return raster;
}

function drawAxes(ctx, box, minimum, maximum) {
  const { left, top, size } = box;
  ctx.save();
  ctx.fillStyle = ink;
  ctx.strokeStyle = "#8d9aa9";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const position = size * i / 4;
    const label = String(Number((minimum + (maximum - minimum) * i / 4).toFixed(1)));
    const x = left + position;
    const y = top + size - position;
    ctx.beginPath();
    ctx.moveTo(x, top + size);
    ctx.lineTo(x, top + size + 3);
    ctx.moveTo(left - 3, y);
    ctx.lineTo(left, y);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(label, x, top + size + 6);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(label, left - 7, y);
  }
  ctx.restore();
}

function arrow(ctx, x, y, dx, dy, color, thickness, halo, headLimit) {
  const length = Math.hypot(dx, dy);
  if (length < 0.55) return;
  const ux = dx / length, uy = dy / length;
  const head = Math.min(headLimit, length * 0.48);
  const tx = x + dx, ty = y + dy;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(tx, ty);
  ctx.moveTo(tx - head * ux + head * uy * 0.48, ty - head * uy - head * ux * 0.48);
  ctx.lineTo(tx, ty);
  ctx.lineTo(tx - head * ux - head * uy * 0.48, ty - head * uy + head * ux * 0.48);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (halo) {
    ctx.lineWidth = thickness + 1.8;
    ctx.strokeStyle = halo;
    ctx.stroke();
  }
  ctx.lineWidth = thickness;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function marker(ctx, x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 5.5, 0, 2 * Math.PI);
  ctx.moveTo(x - 10, y);
  ctx.lineTo(x - 4, y);
  ctx.moveTo(x + 4, y);
  ctx.lineTo(x + 10, y);
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x, y - 4);
  ctx.moveTo(x, y + 4);
  ctx.lineTo(x, y + 10);
  ctx.strokeStyle = "#12243a";
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

export function drawField(canvas, experiment, prior, ti, metric, selected, arrows) {
  const view = surface(canvas);
  if (!view) return;
  const { ctx, width, height } = view;
  const box = plotBox(width, height);
  const { left, top, size } = box;
  const { axis } = experiment;
  const n = axis.length;
  const spacing = size / (n - 1);
  const raster = rasterize(canvas, experiment, prior, ti, metric);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, size, size);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  // The first and last grid coordinates coincide with pixel centres.
  ctx.drawImage(raster, 0.5, 0.5, n - 1, n - 1, left, top, size, size);
  if (arrows) {
    const velocity = experiment.field(prior, ti, "velocity");
    const scale = size * 0.11 / (experiment.grid.shared_limits.speed[1] || 1);
    const step = Math.max(1, Math.round((n - 1) / 8));
    const start = Math.floor(step / 2);
    for (let iy = start; iy < n; iy += step) {
      for (let ix = start; ix < n; ix += step) {
        const k = (iy * n + ix) * 2;
        arrow(ctx, left + ix * spacing, top + size - iy * spacing,
          velocity[k] * scale, -velocity[k + 1] * scale,
          "rgba(255,255,255,0.92)", 1.1, "rgba(15,36,53,0.55)", 4.3);
      }
    }
  }
  if (selected) marker(ctx, left + selected.ix * spacing, top + size - selected.iy * spacing);
  ctx.restore();
  drawAxes(ctx, box, axis[0], axis[n - 1]);
}

export function pickGridPoint(canvas, event, experiment) {
  const rect = canvas.getBoundingClientRect();
  const { left, top, size } = plotBox(rect.width, rect.height);
  const fx = (event.clientX - rect.left - left) / size;
  const fy = (event.clientY - rect.top - top) / size;
  if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
  const steps = experiment.axis.length - 1;
  return { ix: Math.round(fx * steps), iy: Math.round((1 - fy) * steps) };
}

export function drawVectors(canvas, experiment, prior, ti, selected) {
  const view = surface(canvas);
  if (!view || !selected) return;
  const { ctx, width, height } = view;
  const box = plotBox(width, height);
  const { left, top, size } = box;
  const midX = left + size / 2, midY = top + size / 2;
  const bound = Math.max(2, Math.ceil(experiment.grid.shared_limits.pair_speed[1] / 2) * 2);
  const scale = size / (2 * bound);
  ctx.fillStyle = "#f4f8f8";
  ctx.fillRect(left, top, size, size);
  for (let i = 0; i <= 4; i += 1) {
    const coordinate = size * i / 4;
    ctx.beginPath();
    ctx.moveTo(left + coordinate, top);
    ctx.lineTo(left + coordinate, top + size);
    ctx.moveTo(left, top + coordinate);
    ctx.lineTo(left + size, top + coordinate);
    ctx.strokeStyle = i === 2 ? "#99a6b1" : "#dce5e8";
    ctx.lineWidth = i === 2 ? 1.2 : 1;
    ctx.stroke();
  }
  drawAxes(ctx, box, -bound, bound);
  const point = selected.iy * experiment.axis.length + selected.ix;
  const pairs = experiment.grid.pair_order[prior].length;
  const vectors = experiment.field(prior, ti, "pair_velocity");
  const weights = experiment.field(prior, ti, "weights");
  // Stronger pairs remain visible when two arrows overlap.
  const order = Array.from({ length: pairs }, (_, i) => i)
    .sort((a, b) => weights[point * pairs + a] - weights[point * pairs + b]);
  ctx.save();
  for (const i of order) {
    const k = point * pairs + i;
    ctx.globalAlpha = 0.14 + 0.86 * weights[k];
    arrow(ctx, midX, midY, vectors[2 * k] * scale, -vectors[2 * k + 1] * scale,
      pairColors[i], 2.2, null, 8);
  }
  ctx.globalAlpha = 1;
  const velocity = experiment.field(prior, ti, "velocity");
  arrow(ctx, midX, midY, velocity[2 * point] * scale, -velocity[2 * point + 1] * scale,
    "#192b42", 2.4, "#ffffff", 7);
  ctx.fillStyle = "#192b42";
  ctx.beginPath();
  ctx.arc(midX, midY, 2.3, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
}
