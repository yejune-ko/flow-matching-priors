// The finite-grid highest-density region used by BOTH experiments 02 and 03.
// All points at a tied boundary are included, and all retained locations have
// equal weight in overlap statistics. Cache by the immutable density array.
const domainCache = new WeakMap();
export function densityDomain(density, coverage = .95) {
  let cached = domainCache.get(density);
  if (!cached) { cached = new Map(); domainCache.set(density, cached); }
  if (cached.has(coverage)) return cached.get(coverage);
  const support = new Uint8Array(density.length);
  const byDensity = Array.from({ length: density.length }, (_, i) => i)
    .filter(i => Number.isFinite(density[i]) && density[i] > 0)
    .sort((a, b) => density[b] - density[a]);
  const total = byDensity.reduce((sum, i) => sum + density[i], 0);
  if (!total) return null;
  let mass = 0, densityCutoff = 0;
  for (const i of byDensity) {
    mass += density[i]; densityCutoff = density[i];
    if (mass >= coverage * total) break;
  }
  const domain = byDensity.filter(i => density[i] >= densityCutoff);
  for (const i of domain) support[i] = 1;
  const result = { support, domain, densityCutoff };
  cached.set(coverage, result);
  return result;
}
