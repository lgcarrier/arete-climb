// The mountain: one analytic height function shared by every mesh, the player and the footprints.
// World units are metres. y = 0 is the start of the climb. The player walks toward -Z (s = -z).
import { noise2, fbm2, ridged2, smooth, clamp } from './noise.js';

export const BASE_ALT = 3850, SUMMIT_ALT = 4478;
export const SUMMIT_S = 620;        // ridge length to the summit (m along the crest)
export const RISE = 330;            // world-space rise; altitude readout maps it to the real 628 m
const SOFT = 10;
const K = RISE / (Math.sqrt(SUMMIT_S * SUMMIT_S + SOFT * SOFT) - SOFT);

export function crestX(s) {
  return 16 * Math.sin(s * 0.0068) + 9 * Math.sin(s * 0.024 + 1.3) + 1.6 * Math.sin(s * 0.051 + 0.4);
}
export function crestDX(s) { // derivative of crestX
  return 16 * 0.0068 * Math.cos(s * 0.0068) + 9 * 0.024 * Math.cos(s * 0.024 + 1.3) + 1.6 * 0.051 * Math.cos(s * 0.051 + 0.4);
}
export function crestY(s) {
  const x = s - SUMMIT_S;
  let y = RISE - K * (Math.sqrt(x * x + SOFT * SOFT) - SOFT);
  if (s > 0 && s < SUMMIT_S) y += 5 * Math.sin(s * 0.03) * Math.sin((s / SUMMIT_S) * Math.PI);
  return y;
}
export function crestW(s) { // half-width of the walkable snow crest (trench + wind-carved berms)
  return 1.02 + 0.26 * (0.5 + 0.5 * Math.sin(s * 0.033 + 0.7)) + 0.3 * Math.max(0, Math.sin(s * 0.011 - 1.0)) * smooth(SUMMIT_S - 40, SUMMIT_S, s) + 0.6 * smooth(SUMMIT_S - 8, SUMMIT_S, s) * (1 - smooth(SUMMIT_S, SUMMIT_S + 8, s));
}
// lateral offset of the trodden boot trench from the crest line
export function trenchC(s) { return 0.1 * Math.sin(s * 0.23) + 0.06 * Math.sin(s * 0.61 + 1.0); }

// ---------- sculpted crest micro-relief (shared by geometry, feet and camera) ----------
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const WR = [0, 0];
function worley(x, y) { // F1, F2 of a jittered grid
  const xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const px = cx + 0.12 + 0.76 * hash2(cx, cy), py = cy + 0.12 + 0.76 * hash2(cx + 91, cy - 37);
    const d = (px - x) * (px - x) + (py - y) * (py - y);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  WR[0] = Math.sqrt(d1); WR[1] = Math.sqrt(d2); return WR;
}
export const BOOT = 0.37;
export function crestDetail(d, s, w) {
  const a = Math.abs(d);
  const fade = 1 - smooth(w + 0.15, w + 0.85, a);
  if (fade <= 0) return 0;
  const tc = trenchC(s), e = d - tc, ae = Math.abs(e), side = e >= 0 ? 1 : -1;
  const tw = 0.27 + 0.05 * noise2(s * 0.4, 3.0);
  const bermM = smooth(tw * 0.7, tw * 1.35, ae);
  // trench + berms
  let y = -0.16 * (1 - smooth(tw * 0.45, tw * 1.3, ae));
  const bh = 0.17 + 0.17 * (0.5 + 0.5 * fbm2(s * 0.33 + side * 11, side * 3, 3));
  const bc = tw + 0.3 + 0.1 * noise2(s * 0.45, side * 5);
  const q = (ae - bc) / (ae < bc ? 0.26 : 0.42);
  y += bh * Math.exp(-q * q);
  // wind-carved chunks: worley plateaus with cracks + small broken clods
  let f = worley(d * 3.3 + side * 3.1, s * 2.5);
  const c1 = smooth(0.0, 0.32, f[1] - f[0]) * (0.6 + 0.4 * (1 - f[0]));
  f = worley(d * 7.0 + 7.7, s * 6.0 - 3.3);
  const c2 = smooth(0.0, 0.26, f[1] - f[0]);
  y += (0.13 * c1 + 0.03 * c2) * (0.3 + 0.7 * bermM);
  // churned boot holes along the trench (alternating feet, crampon-chewed rims)
  const tm = 1 - bermM;
  if (tm > 0.01) {
    const i0 = Math.floor(s / BOOT);
    let hole = 0;
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const si = i * BOOT + (hash2(i, 7) - 0.5) * 0.08;
      const li = trenchC(si) + ((i & 1) ? 0.1 : -0.1) + (hash2(i, 13) - 0.5) * 0.05;
      const du = (d - li) / (0.095 + 0.02 * hash2(i, 5)), dv = (s - si) / 0.17;
      const r = Math.sqrt(du * du + dv * dv) + 0.22 * noise2(d * 8, s * 8);
      hole = Math.min(hole, -(0.05 + 0.04 * hash2(i, 3)) * (1 - smooth(0.55, 1.08, r)) + 0.02 * Math.exp(-((r - 1.2) * (r - 1.2)) / 0.04));
    }
    y += hole * tm;
  }
  y += 0.014 * noise2(d * 7, s * 6);
  return y * fade;
}
export function altitudeAt(s) { return BASE_ALT + clamp(crestY(s) / RISE, -1, 1) * (SUMMIT_ALT - BASE_ALT); }
export function pathYaw(s) { return Math.atan2(-crestDX(s), 1); }

export function valleyH(x, z) {
  const dz = z + 400, r = Math.hypot(x * 0.85, dz);
  let y = -1330 + 45 * fbm2(x * 0.0006, z * 0.0006, 3);
  // glacier tongue grooves
  y += 6 * noise2(x * 0.004, z * 0.0012);
  const ring = smooth(2000, 7500, r);
  if (ring > 0) {
    const wx = x + 1100 * fbm2(x * 0.00022 + 5.2, z * 0.00022, 3), wz = z + 1100 * fbm2(x * 0.00022, z * 0.00022 - 3.7, 3);
    const rr = ridged2(wx * 0.00032 + 3.1, wz * 0.00032 - 1.7, 7);
    const big = 0.5 + 0.5 * fbm2(x * 0.00011 + 1.3, z * 0.00011, 3);
    y += ring * (250 + 900 * Math.pow(rr, 1.6) * (0.4 + 0.85 * big));
  }
  y += smooth(1400, 3200, r) * 220 * (0.5 + 0.5 * fbm2(x * 0.0012, z * 0.0012, 4));
  return y;
}

export function ridgeH(x, z) {
  const s = -z, cx = crestX(s), d = x - cx, a = Math.abs(d), side = d >= 0 ? 1 : -1;
  const w = crestW(s);
  let y;
  if (a < w) { const t = a / w; y = -0.14 * t * t; }
  else {
    const u = a - w, k = side > 0 ? 1.0 : 1.12;
    const sl = k * (1.3 + 0.85 * smooth(4, 150, u));
    y = -0.14 - (u * sl) / (1 + u / 3000) - 0.3 * smooth(0, 0.5, u);
    const amp = smooth(1.2, 30, u) * Math.min(1.5 + u * 0.12, 80);
    const rr = ridged2(x * 0.011 + side * 7.3, s * 0.009, 5);
    y += amp * ((rr - 0.5) * 1.7 + 0.8 * fbm2(x * 0.004 + 9, s * 0.004, 3));
    y += smooth(0.6, 6, u) * 0.35 * noise2(x * 0.7, s * 0.5);
    // ribs and couloirs running down the fall line + mid-scale buttresses
    const rib = ridged2(s * 0.05 + side * 3.3, u * 0.01, 3);
    y += smooth(1.5, 22, u) * Math.min(u * 0.09, 16) * (rib - 0.5) * 2.2;
    y += smooth(3, 40, u) * Math.min(u * 0.05, 9) * (ridged2(x * 0.06, s * 0.06 + side, 3) - 0.5) * 2;
  }
  y += (0.035 * noise2(x * 1.7, s * 1.1) + 0.05 * noise2(x * 0.3, s * 0.21)) * smooth(w, w + 1.5, a);
  y += crestDetail(d, s, w);
  return crestY(s) + y;
}

export function heightAt(x, z) {
  const r = ridgeH(x, z);
  if (r > -650 && Math.abs(x - crestX(-z)) < 120) return r; // the valley is far below the crest band
  const v = valleyH(x, z);
  const k = 60; // smooth max so the ridge foot melts into the glacier
  const h = clamp(0.5 + 0.5 * (r - v) / k, 0, 1);
  return v + (r - v) * h + k * h * (1 - h) * 0.5;
}
export function normalAt(x, z, e = 0.08) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz, l = Math.hypot(nx, ny, nz);
  return [nx / l, ny / l, nz / l];
}
