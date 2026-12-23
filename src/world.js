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
export function crestW(s) { // half-width of the walkable snow crest (knife edge!)
  return 0.42 + 0.3 * (0.5 + 0.5 * Math.sin(s * 0.033 + 0.7)) + 0.35 * Math.max(0, Math.sin(s * 0.011 - 1.0)) * smooth(SUMMIT_S - 40, SUMMIT_S, s) + 0.6 * smooth(SUMMIT_S - 8, SUMMIT_S, s) * (1 - smooth(SUMMIT_S, SUMMIT_S + 8, s));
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
    y += ring * (350 + 2300 * Math.pow(rr, 1.15) * (0.4 + 0.85 * big)) + smooth(7000, 18000, r) * 900 * (0.5 + 0.5 * fbm2(x * 0.0002, z * 0.0002, 3));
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
  y += 0.035 * noise2(x * 1.7, s * 1.1) + 0.05 * noise2(x * 0.3, s * 0.21);
  return crestY(s) + y;
}

export function heightAt(x, z) {
  const r = ridgeH(x, z), v = valleyH(x, z);
  const k = 60; // smooth max so the ridge foot melts into the glacier
  const h = clamp(0.5 + 0.5 * (r - v) / k, 0, 1);
  return v + (r - v) * h + k * h * (1 - h) * 0.5;
}
export function normalAt(x, z, e = 0.08) {
  const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz, l = Math.hypot(nx, ny, nz);
  return [nx / l, ny / l, nz / l];
}
