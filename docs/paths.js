const slider = document.querySelector("#time");
const value = document.querySelector("#value");

function draw(canvas, components) {
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  const mid = size / 2;
  const scale = size / 6;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = "#d3dfda";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, mid);
  ctx.lineTo(size, mid);
  ctx.moveTo(mid, 0);
  ctx.lineTo(mid, size);
  ctx.stroke();
  for (const { mean, variance } of components) {
    ctx.beginPath();
    ctx.ellipse(mid + mean[0] * scale, mid - mean[1] * scale,
      Math.sqrt(variance[0]) * scale, Math.sqrt(variance[1]) * scale, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(25, 135, 114, .09)";
    ctx.fill();
    ctx.strokeStyle = "#177665";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

async function main() {
  const response = await fetch("./data/paths.json");
  if (!response.ok) throw new Error("Unable to load paths");
  const frames = await response.json();
  function render() {
    const frame = frames[Number(slider.value)];
    value.textContent = frame.t.toFixed(1);
    for (const [name, components] of Object.entries(frame.priors)) {
      draw(document.getElementById(name), components);
    }
  }
  slider.max = frames.length - 1;
  slider.value = 0;
  slider.addEventListener("input", render);
  render();
  slider.disabled = false;
}

main().catch(() => { value.textContent = "분포 데이터를 불러올 수 없습니다."; });
