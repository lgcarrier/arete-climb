// The mountain: one analytic height function shared by every mesh, the player and the footprints.
// World units are metres. y = 0 is the start of the climb. The player walks toward -Z (s = -z).
import { noise2, fbm2, ridged2, smooth, clamp } from './noise.js';

export const BASE_ALT = 3850, SUMMIT_ALT = 4478;
export const SUMMIT_S = 620;        // ridge length to the summit (m along the crest)
export const RISE = 246;            // world-space rise; altitude readout maps it to the real 628 m
export const BELAYS = [0, 100, 200, 300, 400, 500];
const SOFT = 10;
const K = RISE / (Math.sqrt(SUMMIT_S * SUMMIT_S + SOFT * SOFT) - SOFT);

export function crestX(s) {
  return 16 * Math.sin(s * 0.0068) + 9 * Math.sin(s * 0.024 + 1.3) + 1.6 * Math.sin(s * 0.051 + 0.4)
    + 1.10 * Math.cos((s - 40) * 0.128);
}
export function crestDX(s) { // derivative of crestX
  return 16 * 0.0068 * Math.cos(s * 0.0068) + 9 * 0.024 * Math.cos(s * 0.024 + 1.3) + 1.6 * 0.051 * Math.cos(s * 0.051 + 0.4)
    - 1.10 * 0.128 * Math.sin((s - 40) * 0.128);
}
export function crestY(s) {
  const x = s - SUMMIT_S;
  let y = RISE - K * (Math.sqrt(x * x + SOFT * SOFT) - SOFT);
  if (s > 0 && s < SUMMIT_S) y += 5 * Math.sin(s * 0.03) * Math.sin((s / SUMMIT_S) * Math.PI);
  // Small rolls expose one pitch of trail at a time. Fade out at both ends.
  y += 0.84 * Math.sin(s * 0.151 - 0.86) * smooth(0, 20, s) * smooth(SUMMIT_S, SUMMIT_S - 24, s);
  // The approach crests a small shoulder before the exposed rock traverse.
  y += 2.85 * smooth(5, 36, s) * smooth(71, 34, s);
  return y;
}
export function crestW(s) { // half-width of the walkable snow crest (trench + wind-carved berms)
  const shoulder = 0.31 * smooth(14, 38, s) * smooth(60, 46, s);
  const shelf = 0.36 * smooth(0.05, 0.92, noise2(s * 0.023, 7.0));
  return shoulder + shelf + 1.02 + 0.26 * (0.5 + 0.5 * Math.sin(s * 0.033 + 0.7)) + 0.3 * Math.max(0, Math.sin(s * 0.011 - 1.0)) * smooth(SUMMIT_S - 40, SUMMIT_S, s) + 0.6 * smooth(SUMMIT_S - 8, SUMMIT_S, s) * (1 - smooth(SUMMIT_S, SUMMIT_S + 8, s));
}
// lateral offset of the trodden boot trench from the crest line
export function trenchC(s) { return 0.155 * Math.sin(s * 0.23) + 0.07 * Math.sin(s * 0.61 + 1.0) + 0.034 * noise2(s * 0.27, 3.6); }

// ---------- sculpted crest micro-relief (shared by geometry, feet and camera) ----------
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
// The remnants of older steps overlap in the compacted floor. Vary their width,
// toe angle and depth; break up the imprint where loose snow has collapsed back in.
const STRIDE = 0.395;
function tread(e, s, crumble) {
  const i0 = Math.round(s / STRIDE);
  let depth = 0;
  for (let i = i0 - 1; i <= i0 + 1; i++) {
    const ds = s - (i * STRIDE + 0.18 * (hash2(i, 7) - 0.5));
    if (Math.abs(ds) > 0.32) continue;
    const sign = i & 1 ? 1 : -1;
    const dx = e - sign * (0.075 + 0.04 * hash2(i, 13) + ds * 0.14);
    const u = dx / (0.112 + 0.036 * hash2(i, 5)), v = ds / (0.19 + 0.055 * hash2(i, 4));
    const r = Math.sqrt(u * u + v * v) + 0.16 * crumble;
    depth += (0.025 + 0.06 * hash2(i, 2)) * smooth(1.15, 0.55, r);
    depth -= 0.023 * smooth(0.28, 0, Math.abs(r - 1.12));
  }
  return depth;
}

// Surface and material use the same wind-scoured channel. 'out' is optional so
// foot and axe queries can sample the identical surface without allocating.
export function crestDetail(d, s, w, out) {
  const fade = smooth(w + 0.74, w + 0.08, Math.abs(d));
  if (out) out.track = 0;
  if (fade <= 0) return 0;
  const e = d - trenchC(s), r = Math.abs(e), side = e > 0 ? 1 : -1;
  const drift = noise2(s * 0.17, side * 7.4);
  const bulge = noise2(s * 0.62, side * 2.9);
  const crust = noise2(d * 3.1, s * 2.3);
  const chip = noise2(d * 8.1 + 7, s * 6.2);
  const cut = 0.31 + 0.065 * noise2(s*0.29, 4.73) + 0.064 * bulge + 0.045 * drift + 0.028 * crust + 0.014 * chip;
  const rim = r - cut;
  const inner = smooth(-0.09, 0.064, rim);
  const upper = smooth(-0.018, 0.15 + 0.065 * drift, rim);
  const churn = smooth(0.26, 0, Math.abs(rim));

  // A shallow winding trough, steep broken lips, then an asymmetrical rounded
  // cap. Snow runs out gradually on the windward flank beyond the cap.
  const summit = cut + 0.29 + 0.19 * drift + 0.14 * bulge;
  const q = (r - summit) / (r < summit ? 0.28 : 0.48);
  const bank = (0.167 + 0.126 * drift + 0.13 * bulge) * Math.exp(-q * q);
  const wave = fbm2(d * 1.21 + 8.4, s * 0.94, 3);
  let y = -0.154 * (1 - inner) + upper * bank + (0.037 + 0.108 * upper) * wave;

  // Longer wind deposits are offset from the beaten path and break up the
  // skyline. The lee side piles up into pronounced scalloped cornices.
  const wind = noise2(s * 0.13, side * 3.3);
  const lip = (r - 0.8 + 0.18 * drift - 0.28 * wind) / (0.5 + 0.22 * drift);
  y += upper * (0.078 + 0.31 * wind + 0.11 * wave) * Math.exp(-lip * lip);

  // Crumbling grains and broken plates concentrated at the cut. Leave broad,
  // relatively smooth swaths of untouched snow beyond the churn.
  const plate = noise2(d * 4.7 + 0.43 * crust, s * 3.4 + 4.3);
  y += (0.014 + 0.042 * churn) * crust + (0.003 + 0.028 * churn) * chip;
  y += (0.009 + 0.068 * churn) * smooth(-0.1, 0.58, plate);
  if (rim < 0.06) y -= (1 - inner) * tread(e, s, chip);
  if (out) out.track = smooth(0.13, -0.08, rim) * Math.min(1, 0.82 + 0.18 * crust - 0.15 * plate);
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

export function ridgeH(x, z, out) {
  const s = -z, cx = crestX(s), d = x - cx, a = Math.abs(d), side = d >= 0 ? 1 : -1;
  const w = crestW(s) + 0.3 * noise2(s * 0.13, side * 3.3) + 0.12 * noise2(s * 0.39, 3.2 * side);
  let y;
  if (a < w) { const t = a / w; y = -0.14 * t * t; }
  else {
    const u = a - w, k = side > 0 ? 1.0 : 1.12;
    const sl = k * (1.3 + 0.85 * smooth(4, 150, u));
    y = -0.14 - (u * sl) / (1 + u / 3000) - 0.3 * smooth(0, 0.5, u);
    if (u > 0.5) {
      const amp = smooth(0.5, 8, u) * Math.min(1 + u * 0.44, 135);
      const rr = ridged2(x * 0.011 + side * 7.3, s * 0.009, 5);
      y += amp * ((rr - 0.5) * 1.7 + 0.8 * fbm2(x * 0.004 + 9, s * 0.004, 3));
      y += smooth(0.6, 4, u) * 0.48 * noise2(x * 0.7, s * 0.5);
    }
    // ribs and couloirs running down the fall line + mid-scale buttresses
    if (u > 1.5) {
      const rib = ridged2(s * 0.05 + side * 3.3, u * 0.01, 3);
      y += smooth(1.5, 22, u) * Math.min(u * 0.09, 16) * (rib - 0.5) * 2.2;
      y += smooth(3, 40, u) * Math.min(u * 0.05, 9) * (ridged2(x * 0.06, s * 0.06 + side, 3) - 0.5) * 2;
    }
    y += (0.035 * noise2(x * 1.7, s * 1.1) + 0.05 * noise2(x * 0.3, s * 0.21)) * smooth(0, 1.5, u);
  }
  y += crestDetail(d, s, w, out);
  return crestY(s) + y;
}

export function baseHeightAt(x, z) {
  const d = Math.abs(x - crestX(-z));
  if (d >= 1400) return valleyH(x, z); // beyond the toe even the highest buttress is below the ice
  const r = ridgeH(x, z);
  if (r > -650 && d < 120) return r; // the valley is far below the crest band
  const v = valleyH(x, z);
  const k = 60; // smooth max so the ridge foot melts into the glacier
  const h = clamp(0.5 + 0.5 * (r - v) / k, 0, 1);
  return v + (r - v) * h + k * h * (1 - h) * 0.5;
}
export const heightAt = baseHeightAt;
export function normalAt(x, z, e = 0.08) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz, l = Math.hypot(nx, ny, nz);
  return [nx / l, ny / l, nz / l];
}
