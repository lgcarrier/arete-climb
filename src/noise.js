// Seeded 2D simplex noise + fractal helpers (CPU side terrain generation)
const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
const perm = new Uint8Array(512), gx = new Float32Array(512), gy = new Float32Array(512);
(function seed(s) {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; const a = (perm[i] / 256) * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
})(4478);

export function noise2(x, y) {
  const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s);
  const t = (i + j) * G2, x0 = x - (i - t), y0 = y - (j - t);
  const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  const ii = i & 255, jj = j & 255;
  let n = 0, tt;
  tt = 0.5 - x0 * x0 - y0 * y0; if (tt > 0) { const g = perm[ii + perm[jj]]; tt *= tt; n += tt * tt * (gx[g] * x0 + gy[g] * y0); }
  tt = 0.5 - x1 * x1 - y1 * y1; if (tt > 0) { const g = perm[ii + i1 + perm[jj + j1]]; tt *= tt; n += tt * tt * (gx[g] * x1 + gy[g] * y1); }
  tt = 0.5 - x2 * x2 - y2 * y2; if (tt > 0) { const g = perm[ii + 1 + perm[jj + 1]]; tt *= tt; n += tt * tt * (gx[g] * x2 + gy[g] * y2); }
  return 70 * n; // ~[-1,1]
}
export function fbm2(x, y, oct = 4) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f, y * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
// ridged multifractal in [0,1], sharp crests like alpine aretes
export function ridged2(x, y, oct = 5) {
  let a = 0.5, f = 1, s = 0, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(noise2(x * f + i * 17.3, y * f - i * 9.1));
    v *= v; v *= w; w = Math.min(1, Math.max(0, v * 1.6));
    s += a * v; n += a; a *= 0.5; f *= 2.07;
  }
  return s / n;
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
