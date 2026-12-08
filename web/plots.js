// 모든 지도에서 같은 좌표 변환을 사용한다. iy = 0은 그림의 아래쪽이다.
function surface(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.font = width < 220 ? "10px system-ui" : "12px system-ui";
  return { ctx, width, height };
}

function bounds(width, height) {
  return { left: width < 220 ? 23 : 33, right: width - 12, top: 12, bottom: height - 22 };
}

function plane(canvas, axis) {
  const { ctx, width, height } = surface(canvas);
  const { left, right, top, bottom } = bounds(width, height);
  const min = axis[0], max = axis.at(-1);
  const x = value => left + (right - left) * (value - min) / (max - min);
  const y = value => bottom - (bottom - top) * (value - min) / (max - min);
  return { ctx, width, left, right, top, bottom, x, y, min, max };
}

function axes(p, grid = false) {
  const { ctx, width, left, right, top, bottom, x, y, min, max } = p;
  const n = width < 220 ? 2 : 4;
  ctx.strokeStyle = "#d6d9d4"; ctx.fillStyle = "#465258"; ctx.lineWidth = 1;
  for (let i = 0; i <= n; i++) {
    const value = min + (max - min) * i / n;
    if (grid) {
      ctx.beginPath(); ctx.moveTo(x(value), top); ctx.lineTo(x(value), bottom);
      ctx.moveTo(left, y(value)); ctx.lineTo(right, y(value)); ctx.stroke();
    }
    ctx.textAlign = "center"; ctx.fillText(value, x(value), bottom + 13);
    ctx.textAlign = "right"; ctx.fillText(value, left - 4, y(value) + 3);
  }
  ctx.strokeRect(left, top, right - left, bottom - top);
  ctx.fillText("y", left - 8, 9); ctx.fillText("x", right + 9, bottom + 12);
}

export function scatter(canvas, axis, samples, t, color) {
  const p = plane(canvas, axis);
  axes(p, true);
  const { ctx, left, top, right, bottom, x, y } = p;
  ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
  ctx.fillStyle = color; ctx.globalAlpha = .53;
  const radius = p.width < 220 ? 1.25 : 2;
  samples.x0.forEach(([x0, y0], i) => {
    const [x1, y1] = samples.x1[i];
    ctx.beginPath(); ctx.arc(x((1 - t) * x0 + t * x1), y((1 - t) * y0 + t * y1), radius, 0, 2 * Math.PI); ctx.fill();
  });
  ctx.restore();
}

// 밀도 격자에서 한 등고선을 추출해 분산 차이가 실제로 관측되는 영역을 표시한다.
function contour(p, axis, values, dash) {
  const n = axis.length, cut = .1 * Math.max(...values);
  const { ctx, x, y } = p;
  ctx.beginPath();
  for (let iy = 0; iy < n - 1; iy++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const i = iy * n + ix;
      const v = [values[i], values[i + 1], values[i + n + 1], values[i + n]];
      const corners = [[ix, iy], [ix + 1, iy], [ix + 1, iy + 1], [ix, iy + 1]];
      const hits = [];
      for (let a = 0; a < 4; a++) {
        const b = (a + 1) % 4;
        if ((v[a] < cut) === (v[b] < cut)) continue;
        const u = (cut - v[a]) / (v[b] - v[a]);
        const [ax, ay] = corners[a], [bx, by] = corners[b];
        hits.push([x(axis[ax] + u * (axis[bx] - axis[ax])), y(axis[ay] + u * (axis[by] - axis[ay]))]);
      }
      for (let j = 0; j + 1 < hits.length; j += 2) {
        ctx.moveTo(...hits[j]); ctx.lineTo(...hits[j + 1]);
      }
    }
  }
  // 단위 격자 선분을 잇기 때문에 두 prior는 선색으로도 구별한다.
  ctx.strokeStyle = dash ? "#1a1814" : "#275c74"; ctx.lineWidth = dash ? 1.6 : 1;
  ctx.setLineDash(dash ? [2, 2] : []); ctx.stroke(); ctx.setLineDash([]);
}

// 원본 수치는 보존하고, 색상 범위를 넘는 값만 끝색으로 표시한다.
export function heatmap(canvas, axis, values, limit, point, densityFrame) {
  const p = plane(canvas, axis);
  const n = axis.length, texture = document.createElement("canvas");
  texture.width = texture.height = n;
  const brush = texture.getContext("2d"), pixels = brush.createImageData(n, n);
  const pale = [248, 247, 242], blue = [35, 109, 152], orange = [189, 89, 46], purple = [82, 65, 120];
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const v = values[iy * n + ix], u = Math.min(1, Math.abs(v) / (limit || 1));
      const color = densityFrame ? (v < 0 ? blue : orange) : purple;
      const offset = ((n - 1 - iy) * n + ix) * 4;
      for (let k = 0; k < 3; k++) pixels.data[offset + k] = pale[k] + (color[k] - pale[k]) * u;
      pixels.data[offset + 3] = 255;
    }
  }
  brush.putImageData(pixels, 0, 0);
  const { ctx, left, right, top, bottom, x, y } = p;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(texture, .5, .5, n - 1, n - 1, left, top, right - left, bottom - top);
  if (densityFrame) {
    contour(p, axis, densityFrame.gaussian.density, false);
    contour(p, axis, densityFrame.gmm.density, true);
  }
  axes(p);
  ctx.beginPath(); ctx.arc(x(axis[point.ix]), y(axis[point.iy]), 4, 0, Math.PI * 2);
  ctx.strokeStyle = "white"; ctx.lineWidth = 4; ctx.stroke();
  ctx.strokeStyle = "#15191a"; ctx.lineWidth = 1.7; ctx.stroke();
}

export function hitPoint(canvas, event, n) {
  const box = canvas.getBoundingClientRect();
  const { left, right, top, bottom } = bounds(box.width, box.height);
  const x = event.clientX - box.left, y = event.clientY - box.top;
  if (x < left || x > right || y < top || y > bottom) return null;
  return { ix: Math.round((n - 1) * (x - left) / (right - left)), iy: Math.round((n - 1) * (bottom - y) / (bottom - top)) };
}

export function overlapCurve(canvas, times, metrics, selected) {
  const { ctx, width, height } = surface(canvas);
  const left = 38, right = width - 12, top = 12, bottom = height - 23;
  const x = t => left + t * (right - left);
  const y = rate => bottom - rate * (bottom - top);
  ctx.textAlign = "right";
  for (const value of [0, .2, .5, 1]) {
    ctx.fillStyle = "#455157"; ctx.fillText(`${Math.round(100 * value)}%`, left - 4, y(value) + 4);
    ctx.strokeStyle = value === .2 ? "#8a8e89" : "#e0e3de";
    ctx.setLineDash(value === .2 ? [3, 3] : []);
    ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(right, y(value)); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.textAlign = "center";
  for (const t of [0, .25, .5, .75, 1]) ctx.fillText(t, x(t), bottom + 16);
  ctx.strokeStyle = "#6e7979"; ctx.beginPath(); ctx.moveTo(x(times[selected]), top); ctx.lineTo(x(times[selected]), bottom); ctx.stroke();
  for (const [objective, color] of [["cfm", "#236d98"], ["oracle", "#bd592e"]]) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.beginPath();
    let connected = false;
    metrics[objective].forEach(({ top20_overlap: value }, i) => {
      if (!Number.isFinite(value)) { connected = false; return; }
      if (connected) ctx.lineTo(x(times[i]), y(value));
      else ctx.moveTo(x(times[i]), y(value));
      connected = true;
    });
    ctx.stroke();
  }
}
