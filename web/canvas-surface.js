// Software rendering of the same indexed surface used by the WebGL renderer.
// Pixel depth, texture coordinates and normals are interpolated on each triangle.
const textureCache = new WeakMap();
const LIGHT_LENGTH = Math.hypot(-.35, -.45, .82);
const LIGHT_X = -.35 / LIGHT_LENGTH, LIGHT_Y = -.45 / LIGHT_LENGTH, LIGHT_Z = .82 / LIGHT_LENGTH;
const ALPHA_CUTOFF = .35 * 255;
const MAX_SUPERSAMPLED_PIXELS = 900_000;
const MAX_PLAYBACK_PIXELS = 65_536;

function texturePixels(data) {
  let texture = textureCache.get(data);
  if (!texture) {
    const source = data.texture;
    const context = source.getContext("2d");
    const image = context.getImageData(0, 0, source.width, source.height);
    texture = { pixels: image.data, width: source.width, height: source.height };
    textureCache.set(data, texture);
  }
  return texture;
}

export function createCanvasSurface(canvas) {
  const output = canvas.getContext("2d", { alpha: true });
  if (!output) throw new Error("The software surface requires a separate 2D canvas.");
  const bufferCanvas = typeof OffscreenCanvas === "function"
    ? new OffscreenCanvas(1, 1)
    : (canvas.ownerDocument || document).createElement("canvas");
  const bufferContext = bufferCanvas.getContext("2d", { alpha: true });
  let width = 0, height = 0, image, depth, projected = new Float64Array(0);

  function draw(data, frame) {
    output.setTransform(1, 0, 0, 1, 0, 0);
    output.clearRect(0, 0, canvas.width, canvas.height);
    if (!data?.mesh || !frame || frame.width <= 0 || frame.height <= 0) return;

    // Playback keeps the exact 129² geometry with a bounded raster budget.
    // Pausing restores the original supersampled image in the next render.
    const scale = frame.playing
      ? Math.min(1, Math.sqrt(MAX_PLAYBACK_PIXELS / (frame.width * frame.height)))
      : Math.max(1, Math.min(1.5, Math.sqrt(MAX_SUPERSAMPLED_PIXELS / (frame.width * frame.height))));
    const nextWidth = Math.max(1, Math.round(frame.width * scale));
    const nextHeight = Math.max(1, Math.round(frame.height * scale));
    if (width !== nextWidth || height !== nextHeight) {
      width = nextWidth; height = nextHeight;
      bufferCanvas.width = width; bufferCanvas.height = height;
      image = bufferContext.createImageData(width, height);
      depth = new Float64Array(width * height);
    }
    image.data.fill(0); depth.fill(-Infinity);
    const rgba = image.data;
    const vertices = data.mesh.vertices, indices = data.mesh.indices, vertexCount = vertices.length / 8;
    if (projected.length !== vertexCount * 3) projected = new Float64Array(vertexCount * 3);
    const sx = width / frame.width, sy = height / frame.height;
    const mid = frame.mid ?? 0, zScale = frame.zScale || 1;
    for (let i = 0, j = 0; i < vertices.length; i += 8, j += 3) {
      const p = frame.project(vertices[i] + mid, vertices[i + 1] + mid, vertices[i + 2] / zScale);
      projected[j] = p.x * sx; projected[j + 1] = p.y * sy; projected[j + 2] = p.depth;
    }
    const texture = texturePixels(data), texels = texture.pixels, tw = texture.width, th = texture.height;
    const lastTX = tw - 1, lastTY = th - 1;

    for (let t = 0; t < indices.length; t += 3) {
      const ia = indices[t], ib = indices[t + 1], ic = indices[t + 2];
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const x0 = projected[a], y0 = projected[a + 1], z0 = projected[a + 2];
      const x1 = projected[b], y1 = projected[b + 1], z1 = projected[b + 2];
      const x2 = projected[c], y2 = projected[c + 1], z2 = projected[c + 2];
      const minX = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - .5));
      const maxX = Math.min(width - 1, Math.floor(Math.max(x0, x1, x2) - .5));
      const minY = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - .5));
      const maxY = Math.min(height - 1, Math.floor(Math.max(y0, y1, y2) - .5));
      if (minX > maxX || minY > maxY) continue;
      const determinant = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(determinant) < 1e-10) continue;
      const inverse = 1 / determinant;
      const dxA = (y1 - y2) * inverse, dyA = (x2 - x1) * inverse;
      const dxB = (y2 - y0) * inverse, dyB = (x0 - x2) * inverse;
      let rowA = dxA * (minX + .5 - x2) + dyA * (minY + .5 - y2);
      let rowB = dxB * (minX + .5 - x2) + dyB * (minY + .5 - y2);
      const va = ia * 8, vb = ib * 8, vc = ic * 8;
      const ax = vertices[va + 3], ay = vertices[va + 4], az = vertices[va + 5], au = vertices[va + 6], av = vertices[va + 7];
      const bx = vertices[vb + 3], by = vertices[vb + 4], bz = vertices[vb + 5], bu = vertices[vb + 6], bv = vertices[vb + 7];
      const cx = vertices[vc + 3], cy = vertices[vc + 4], cz = vertices[vc + 5], cu = vertices[vc + 6], cv = vertices[vc + 7];
      for (let y = minY; y <= maxY; y++, rowA += dyA, rowB += dyB) {
        let wa = rowA, wb = rowB;
        for (let x = minX, pixel = y * width + minX; x <= maxX; x++, pixel++, wa += dxA, wb += dxB) {
          const wc = 1 - wa - wb;
          if (wa < -1e-7 || wb < -1e-7 || wc < -1e-7) continue;
          const z = wa * z0 + wb * z1 + wc * z2;
          if (z < depth[pixel]) continue;
          const u = wa * au + wb * bu + wc * cu, v = wa * av + wb * bv + wc * cv;
          // A canvas's first row is the top, whereas the mesh has v=0 at the bottom.
          const tx = Math.max(0, Math.min(lastTX, u * tw - .5));
          const ty = Math.max(0, Math.min(lastTY, (1 - v) * th - .5));
          const ix = Math.floor(tx), iy = Math.floor(ty), fx = tx - ix, fy = ty - iy;
          const k00 = (iy * tw + ix) * 4;
          const k10 = (iy * tw + Math.min(ix + 1, lastTX)) * 4;
          const k01 = (Math.min(iy + 1, lastTY) * tw + ix) * 4;
          const k11 = (Math.min(iy + 1, lastTY) * tw + Math.min(ix + 1, lastTX)) * 4;
          const q00 = (1 - fx) * (1 - fy), q10 = fx * (1 - fy), q01 = (1 - fx) * fy, q11 = fx * fy;
          const alpha = texels[k00 + 3] * q00 + texels[k10 + 3] * q10 + texels[k01 + 3] * q01 + texels[k11 + 3] * q11;
          if (alpha < ALPHA_CUTOFF) continue;
          const nx = wa * ax + wb * bx + wc * cx, ny = wa * ay + wb * by + wc * cy, nz = wa * az + wb * bz + wc * cz;
          const inverseLength = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          const diffuse = Math.max(0, (nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z) * inverseLength);
          const lighting = .81 + .19 * diffuse, out = pixel * 4;
          rgba[out] = (texels[k00] * q00 + texels[k10] * q10 + texels[k01] * q01 + texels[k11] * q11) * lighting;
          rgba[out + 1] = (texels[k00 + 1] * q00 + texels[k10 + 1] * q10 + texels[k01 + 1] * q01 + texels[k11 + 1] * q11) * lighting;
          rgba[out + 2] = (texels[k00 + 2] * q00 + texels[k10 + 2] * q10 + texels[k01 + 2] * q01 + texels[k11 + 2] * q11) * lighting;
          rgba[out + 3] = alpha;
          depth[pixel] = z;
        }
      }
    }
    bufferContext.putImageData(image, 0, 0);
    output.imageSmoothingEnabled = true; output.imageSmoothingQuality = frame.playing ? "low" : "high";
    output.drawImage(bufferCanvas, 0, 0, canvas.width, canvas.height);
    return { width, height, triangles: indices.length / 3 };
  }
  return { draw };
}
