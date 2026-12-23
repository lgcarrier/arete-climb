// The mountain: one analytic height function shared by every mesh, the player and the footprints.
// World units are metres. y = 0 is the start of the climb. The player walks toward -Z (s = -z).
import { noise2, fbm2, ridged2, smooth, clamp } from './noise.js';

export const BASE_ALT = 3850, SUMMIT_ALT = 4478;
export const SUMMIT_S = 620;        // ridge length to the summit (m along the crest)
export const RISE = 175;            // world-space rise (a traverse-like ~16 deg crest); altitude readout maps it to the real 628 m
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
const sq = (v) => v * v;
// worley with the id of the nearest cell (for per-pillow heights)
const WR3 = [0, 0, 0];
function worleyId(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const px = cx + 0.1 + 0.8 * hash2(cx, cy), py = cy + 0.1 + 0.8 * hash2(cx + 91, cy - 37);
    const d = (px - x) * (px - x) + (py - y) * (py - y);
    if (d < d1) { d2 = d1; d1 = d; id = hash2(cx * 7 + 3, cy * 13 - 5); } else if (d < d2) d2 = d;
  }
  WR3[0] = Math.sqrt(d1); WR3[1] = Math.sqrt(d2); WR3[2] = id; return WR3;
}
// Individual post-holed boot prints left by earlier climbers: staggered left/right, irregular alpine strides.
export const STRIDE = 0.65;
const STEP = { s: 0, l: 0, c: 1, sn: 0, dep: 0, len: 0 };
export function bootStep(i) {
  const si = i * STRIDE + (hash2(i, 7) - 0.5) * 0.2;           // 0.45..0.85 m apart, mostly 0.55..0.75
  const side = (i & 1) ? 1 : -1;
  const yaw = side * (0.06 + 0.1 * hash2(i, 17)) + (hash2(i, 19) - 0.5) * 0.14; // slight toe-out
  STEP.s = si; STEP.l = trenchC(si) + side * (0.1 + 0.05 * hash2(i, 13));
  STEP.c = Math.cos(yaw); STEP.sn = Math.sin(yaw);
  STEP.dep = 0.15 + 0.09 * hash2(i, 3); STEP.len = 1 + 0.12 * (hash2(i, 23) - 0.5);
  return STEP;
}
export const BOOT = STRIDE;
export function crestDetail(d, s, w) {
  const a = Math.abs(d);
  const fade = 1 - smooth(w + 0.15, w + 0.85, a);
  if (fade <= 0) return 0;
  // broad wind-packed swells + raw wind-crusted pillows (soft domes, shallow seams: no quilt, no corridor)
  let y = 0.1 * fbm2(d * 0.9 + 3.1, s * 0.7, 3);
  let f = worleyId(d * 1.5 + 3.1, s * 1.05 + 0.5 * noise2(d * 1.1, s * 0.7));
  const dome = Math.max(0, 1 - sq(f[0] / 0.85));
  const seam = smooth(0.0, 0.3, f[1] - f[0]);
  y += (0.03 + 0.13 * f[2]) * Math.pow(dome, 0.7) * (0.6 + 0.4 * seam);
  // broken crust slabs
  f = worleyId(d * 4.4 - 7.7, s * 3.5 + 2.2);
  y += 0.022 * f[2] * smooth(0.0, 0.12, f[1] - f[0]);
  // sastrugi: sharp wind ribs running across the crest
  const sas = ridged2(s * 2.2 + 0.6 * noise2(d * 0.9, s * 0.5), d * 0.7 + 5.0, 3);
  y += 0.035 * (sas - 0.45);
  // lee cornice lip and windward roll
  y += 0.12 * Math.exp(-sq((d + w * 0.82) / 0.28)) * (0.6 + 0.4 * noise2(s * 0.7, 1.7));
  y += 0.06 * Math.exp(-sq((d - w * 0.7) / 0.35));
  // individual boot post-holes (deep cavity + crumbly raised rim)
  const tm = 1 - smooth(0.45, 0.75, Math.abs(d - trenchC(s)));
  y *= 1 - 0.4 * tm; // older tracks have settled the pillows a little along the line
  if (tm > 0.01) {
    const i0 = Math.round(s / STRIDE);
    const crum = noise2(d * 16, s * 16), crum2 = noise2(d * 37 + 3, s * 37);
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const st = bootStep(i);
      const ds = s - st.s, dd = d - st.l;
      if (Math.abs(ds) > 0.36 || Math.abs(dd) > 0.3) continue;
      const u = ds * st.c - dd * st.sn, v = ds * st.sn + dd * st.c;
      const L = 0.16 * st.len, W = (u > 0 ? 0.072 : 0.084);   // narrower heel (u>0 = behind), wider forefoot
      const q = Math.pow(Math.abs(u / L), 3) + Math.pow(Math.abs(v / W), 3);
      const r = Math.cbrt(q) + 0.1 * crum + 0.04 * crum2;
      const toe = 1 + 0.25 * smooth(0.2, -0.9, u / L);          // crampon front points kick the toe deeper
      const floor = 0.012 * noise2(u * 30, v * 30);
      y += (-(st.dep * toe) * (1 - smooth(0.72, 1.02, r)) + floor * (1 - smooth(0.6, 0.9, r))) * tm;
      y += (0.05 + 0.025 * crum) * Math.exp(-sq((r - 1.16) / 0.17)) * (0.7 + 0.6 * Math.max(0, crum2)) * tm;
    }
  }
  y += 0.012 * noise2(d * 7, s * 6) + 0.006 * noise2(d * 23, s * 19);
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


// ---------- towering neighbours, higher than our ridge (their own meshes + the mountain shadow) ----------
// x, z: base centre; top: summit y; R: base radius; n: faces; rot: face rotation; seed
export const PEAKS = [
  { x: 833, z: 1513, top: 810, R: 1500, n: 3, rot: 0.4, seed: 1.7, name: 'needle' },     // sun side, behind: casts the shadow across the ridge
  { x: -1450, z: -3400, top: 2000, R: 1500, n: 4, rot: 0.25, seed: 3.3, name: 'pyramid' }, // ahead-left giant
  { x: 2000, z: -3900, top: 1700, R: 1500, n: 3, rot: 1.1, seed: 5.9, name: 'massif' },   // ahead-right
  { x: -3100, z: -1000, top: 1400, R: 1350, n: 4, rot: 0.8, seed: 7.1, name: 'west' },     // left wall
  { x: 3300, z: -1400, top: 1300, R: 1350, n: 3, rot: 0.2, seed: 9.4, name: 'east' },        // right wall
];
export function peakH(p, x, z) {
  const dx = x - p.x, dz = z - p.z;
  if (dx * dx + dz * dz > (p.R * 1.45) * (p.R * 1.45)) return -1e9;
  const wx = dx + 190 * noise2(dx * 0.0009 + p.seed, dz * 0.0009), wz = dz + 190 * noise2(dx * 0.0009 - 4.1, dz * 0.0009 - p.seed);
  const r = Math.hypot(wx, wz) / p.R;
  const sec = (2 * Math.PI) / p.n, th = Math.atan2(wz, wx) + p.rot;
  const m = (((th % sec) + sec) % sec) - sec / 2;
  const t = r * (0.45 + 0.55 * Math.cos(m) / Math.cos(sec / 2) * Math.cos(sec / 2)) ;
  let y = p.top - (p.top + 1330) * Math.pow(Math.max(t, 0), 0.7);
  const dep = Math.min(1, t * 2.4);
  const nx = x * 0.0017 + p.seed * 3.1, nz = z * 0.0017 - p.seed;
  y += dep * 320 * (ridged2(nx, nz, 6) - 0.45);
  y += dep * 120 * (ridged2(x * 0.006 + p.seed, z * 0.006, 4) - 0.5);
  y += dep * 40 * fbm2(x * 0.02 + p.seed, z * 0.02, 3);
  // couloirs and buttresses running down the fall line
  y += dep * 110 * (ridged2(th * 2.2 + p.seed, r * 3.0, 3) - 0.5);
  // the summit block: a sharp granite horn
  y += 90 * Math.exp(-r * r * 220) * (0.6 + 0.4 * noise2(dx * 0.02, dz * 0.02));
  return y;
}
export function peaksH(x, z) { let y = -1e9; for (const p of PEAKS) { const h = peakH(p, x, z); if (h > y) y = h; } return y; }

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

// ridge + valley only (the ribbon and the far grid); the peaks are separate meshes that intersect it
export function baseHeightAt(x, z) {
  const r = ridgeH(x, z);
  if (r > -650 && Math.abs(x - crestX(-z)) < 120) return r; // the valley is far below the crest band
  const v = valleyH(x, z);
  const k = 60; // smooth max so the ridge foot melts into the glacier
  const h = clamp(0.5 + 0.5 * (r - v) / k, 0, 1);
  return v + (r - v) * h + k * h * (1 - h) * 0.5;
}
export function heightAt(x, z) {
  const b = baseHeightAt(x, z);
  if (Math.abs(x - crestX(-z)) < 120 && b > -650) return b;
  return Math.max(b, peaksH(x, z));
}
export function normalAt(x, z, e = 0.08) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz, l = Math.hypot(nx, ny, nz);
  return [nx / l, ny / l, nz / l];
}
