const clamp = value => Math.max(0, Math.min(1, value));
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const smooth = (a, b, value) => {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Continuous color and isolines describe the original variance field. Neither
// the color scale nor the contour levels depend on the current frame's range.
export function makeVarianceTexture(spec, sample) {
  const size = spec.textureSize || 768, n = spec.axis.length;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d"), image = context.createImageData(size, size);
  const paintSize = Math.max(1, Math.round(spec.paintSize || 640));
  const stops = (spec.colorStops?.length >= 2 ? spec.colorStops : [[0, "#ffffff"], [1, spec.color || "#626d7c"]])
    .map(([position, color]) => [position, rgb(color)]);
  const minimum = Math.min(...spec.values), maximum = Math.max(...spec.values);
  // A constant field has no isolines. In particular, V=2 at t=1 must remain
  // a uniform plane rather than being painted as one large contour.
  const sqrtColor = spec.colorScale === "sqrt";
  const levels = [1, 2, 3, 4, 5].map(step => ({ value: spec.limit * step / 6, light: step >= (sqrtColor ? 2 : 3) }))
    .filter(level => minimum < level.value && level.value < maximum);
  const darkInk = rgb("#28634e"), lightInk = rgb("#d8ede2"), supportInk = rgb("#aeb7c1");
  const masked = Boolean(spec.analysis && spec.density);
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const u = (col + .5) / size, v = 1 - (row + .5) / size;
    let alpha = 1, edge = 0;
    if (masked) {
      const den = sample(spec.density, n, u, v), cut = spec.analysis.densityCutoff;
      const de = Math.max(1e-12, den.gradient * .55 / paintSize);
      alpha = smooth(cut - de, cut + de, den.value);
      if (alpha <= 0) continue;
      if (den.gradient >= 1e-12) {
        const distance = Math.abs(den.value - cut) * paintSize / den.gradient;
        edge = .45 * (1 - smooth(0, 1, distance));
      }
    }
    const value = sample(spec.values, n, u, v);
    const linear = clamp(value.value / spec.limit), t = sqrtColor ? Math.sqrt(linear) : linear;
    let segment = 0;
    while (segment < stops.length - 2 && t > stops[segment + 1][0]) segment++;
    const [a, low] = stops[segment], [b, high] = stops[segment + 1];
    const fraction = clamp((t - a) / (b - a));
    const color = low.map((channel, k) => channel + (high[k] - channel) * fraction);
    if (value.gradient > 1e-10) for (const { value: level, light } of levels) {
      const distance = Math.abs(value.value - level) * paintSize / value.gradient;
      // Quiet isolines keep the fill readable without looking like raised ridges.
      const coverage = 1 - smooth(.05, .8, distance);
      if (!coverage) continue;
      const ink = light ? lightInk : darkInk;
      const opacity = coverage * .24;
      for (let k = 0; k < 3; k++) color[k] += (ink[k] - color[k]) * opacity;
    }
    if (edge) for (let k = 0; k < 3; k++) color[k] += (supportInk[k] - color[k]) * edge;
    const offset = (row * size + col) * 4;
    image.data[offset] = color[0]; image.data[offset + 1] = color[1]; image.data[offset + 2] = color[2]; image.data[offset + 3] = Math.round(alpha * 255);
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
