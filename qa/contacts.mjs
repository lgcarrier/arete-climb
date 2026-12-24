// Run with node qa/contacts.mjs (Node 22.15+). Mirror the game's import map.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { crestX, trenchC, pathYaw, SUMMIT_S, heightAt } from '../src/world.js';

const three = new URL('../vendor/three.module.min.js', import.meta.url).href;
registerHooks({ resolve(id, context, next) { return next(id === 'three' ? three : id, context); } });
const { Scene, Raycaster } = await import('three');
const { buildWorld, RIBBON } = await import('../src/terrain.js');
const { band } = buildWorld(new Scene(), 'high');
const ray = new Raycaster();
const [firstKey, secondKey] = band.lo.keys();
const rowsPerMetre = 40, rows = (secondKey - firstKey) * rowsPerMetre + 1;
ray.ray.direction.set(0, -1, 0);

// Discover the row stride from the first indexed triangle (0, 1, nextRow).
// Only raycast the load-bearing grid, excluding skirts and loose snow chips.
function grid(mesh) {
  const g = mesh.geometry, p = g.attributes.position;
  const cols = g.index.getX(2);
  return { g, p, cols };
}
function meshHeight(x, z) {
  const key = band.key(-z), mesh = band.fine.get(key);
  const { g, cols } = grid(mesh);
  const row = Math.floor((-z - key) * rowsPerMetre), stride = (cols - 1) * 6;
  // Include both neighbours in case a Float32 vertex rounds across a row.
  const first = Math.max(0, row - 1), end = Math.min(rows - 1, row + 2);
  g.setDrawRange(first * stride, (end - first) * stride);
  ray.ray.origin.set(x, 1000, z);
  const [hit] = ray.intersectObject(mesh, false);
  g.setDrawRange(0, Infinity);
  assert.ok(hit, `Missing snow under (${x}, ${z})`);
  return hit.point.y;
}

let edgeGap = 0, jointGap = 0;
function checkChunk(s0, previous) {
  const { g, p, cols } = grid(band.fine.get(s0));
  for (const [name, attr] of Object.entries(g.attributes)) {
    assert.ok(attr.array.every(Number.isFinite), `Non-finite ${name} at ${s0} m`);
  }
  assert.ok(g.index.array.every(i => i < p.count), `Invalid index at ${s0} m`);
  for (let r = 0; r < rows; r++) {
    const s = s0 + r / rowsPerMetre, t = (s - RIBBON.s0) / RIBBON.ds, f = t - Math.floor(t);
    for (const side of [0, 1]) {
      const j = Math.floor(t) * 10 + side * 5, i = r * cols + side * (cols - 1);
      const x = (1 - f) * band.rail[j] + f * band.rail[j + 10];
      const y = (1 - f) * band.rail[j + 1] + f * band.rail[j + 11];
      edgeGap = Math.max(edgeGap, Math.hypot(p.getX(i) - x, p.getY(i) - y, p.getZ(i) + s));
    }
  }
  if (previous) {
    for (let i = 0; i < cols; i++) {
      const j = (rows - 1) * cols + i;
      jointGap = Math.max(jointGap, Math.hypot(p.getX(i) - previous.getX(j),
        p.getY(i) - previous.getY(j), p.getZ(i) - previous.getZ(j)));
    }
  }
  return p;
}

// Nominal centred stance, including heel and toe support from main.js footAt().
const centres = [], soles = [], anchors = [];
let previous;
for (let s = 0; s <= SUMMIT_S; s += 0.5) {
  const key = band.key(s);
  if (key !== band.current) {
    band.update(s, Infinity);
    previous = checkChunk(key, previous);
  }
  for (const side of [-1, 1]) {
    const foot = s + 0.12 + side * 0.25, yaw = pathYaw(foot);
    const x = crestX(foot) + trenchC(foot) + side * 0.13;
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    function support(height) {
      const centre = height(x, -foot);
      const toe = height(x + dx * 0.18, -foot + dz * 0.18);
      const heel = height(x - dx * 0.09, -foot - dz * 0.09);
      return { centre, sole: Math.max(centre - 0.012, (toe + 2 * heel) / 3) };
    }
    const a = support(heightAt), b = support(meshHeight);
    centres.push(Math.abs(a.centre - b.centre));
    soles.push(Math.abs(a.sole - b.sole));
  }
  const anchor = s + 0.65, x = crestX(anchor) + trenchC(anchor) + 0.455;
  anchors.push(Math.abs(heightAt(x, -anchor) - meshHeight(x, -anchor)));
}
const mm = m => (m * 1000).toFixed(3);
for (const [name, errors] of Object.entries({ centres, soles, anchors })) {
  errors.sort((a, b) => a - b);
  const p50 = errors[Math.floor(errors.length * 0.5)], p95 = errors[Math.floor(errors.length * 0.95)];
  console.log(`${name} n=${errors.length} | absolute error (mm) p50 ${mm(p50)} p95 ${mm(p95)} max ${mm(errors.at(-1))}`);
  assert.ok(p95 < 0.010 && errors.at(-1) < 0.035, `${name} contact error`);
}
console.log(`Maximum seam gaps (mm) flanks ${mm(edgeGap)}, adjacent fine chunks ${mm(jointGap)}`);
assert.ok(edgeGap < 0.00005 && jointGap === 0, 'Crest seam mismatch');
