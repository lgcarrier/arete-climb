// Builds the ridge: a streamed, densely sculpted crest band (boot trench, berms, clods) with LODs,
// coarse flank ribbons either side, the valley, marker wands and the summit cross.
import * as THREE from 'three';
import { heightAt, ridgeH, crestX, trenchC, crestW, SUMMIT_S, BELAYS, pathYaw } from './world.js';
import { makeTerrainMaterial, hazeProp } from './shaders.js';
import { smooth, lerp } from './noise.js';
import { terrainAt, START, FINISH } from './course.js';

export const RIBBON = { s0: -160, s1: 900, ds: 1.0, half: 60, maxD: 1400 };
export const BAND = 3.6;          // half-width of the sculpted crest band (m)
const CHUNK = 10;                 // band chunk length along the crest (m)

function bandCols(fine) {
  const c = [0];
  if (fine) {
    // Spend 2 cm samples on the trail, easing out to 19 cm on the flanks.
    for (let i = 1; i <= 40; i++) c.push(i * 0.02);
    for (let i = 1; i <= 18; i++) c.push(0.8 + i * 0.05);
    for (let i = 1; i <= 10; i++) c.push(1.7 + i * 0.19);
  } else {
    for (let i = 1; i <= 18; i++) c.push(i * 0.2);
  }
  return c.slice(1).reverse().map(d => -d).concat(c);
}
const COLS_FINE = bandCols(true), COLS_LO = bandCols(false);

// Byte weights on the playable mesh. The first three channels come directly
// from traction. Alpha maps the 3 m strip across the path, relative to the
// trench, so that snow deposits and boot impressions follow its bends.
function surfaceRow(weights, r, s) {
  const cx = trenchC(s);
  const blend = smooth(START, START + 2, s) * smooth(FINISH, FINISH - 2, s);
  for (let c = 0; c < COLS_FINE.length; c++) {
    const lat = COLS_FINE[c] - cx;
    const j = (r * COLS_FINE.length + c) * 4;
    weights[j + 3] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + lat / 3)));
    if (Math.abs(lat) > 1.48) continue;
    const { ice, powder, packed } = terrainAt(s, lat);
    const f = 255 * blend * smooth(1.48, 1.1, Math.abs(lat));
    weights[j] = Math.round(f * ice);
    weights[j + 1] = Math.round(f * powder);
    weights[j + 2] = Math.round(f * packed);
  }
}

// Loose ice chips and broken snow at the sides of the trench. Grow from a
// vertex in the rendered mesh so even chips on steep walls stay attached.
// Each has a buried base, a fractured shoulder and a tilted, blunt cap.
const CHIPS = CHUNK * 40, SIDES = 9, CHIP_VERTS = SIDES * 2 + 2;
function addChips(s0, nr, ds, pos, nor, ao, track, k) {
  let seed = (s0 + 1783) * 131;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const nc = COLS_FINE.length;
  let centre, offset, left = 0;
  const up = new THREE.Vector3(), across = new THREE.Vector3(), along = new THREE.Vector3();
  const point = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < CHIPS; i++) {
    if (left-- <= 0) {
      centre = rand() * CHUNK;
      offset = (rand() < 0.5 ? -1 : 1) * (0.035 + rand() * 0.4);
      left = Math.floor(rand() * 6);
    }
    const r = Math.max(0, Math.min(nr - 1, Math.round((centre + (rand() - 0.5) * 0.18) / ds)));
    const d = trenchC(s0 + ds * r) + offset + (rand() - 0.5) * 0.14;
    const base = r * nc + (nc - 1) / 2 + Math.round(d / 0.02);
    const size = 0.007 + rand() ** 3 * (Math.abs(offset) < 0.18 ? 0.025 : 0.045);
    const width = size * (0.55 + rand()), height = size * (0.4 + rand() * 0.46);
    const yaw = rand() * Math.PI * 2;
    up.fromArray(nor, base * 3);
    across.set(Math.cos(yaw), 0, Math.sin(yaw)).cross(up).normalize();
    along.crossVectors(up, across);
    function vertex(x, y, z) {
      point.fromArray(pos, base * 3).addScaledVector(across, x * width).addScaledVector(up, y * height).addScaledVector(along, z * size);
      point.toArray(pos, k * 3);
      n.copy(across).multiplyScalar(x).addScaledVector(up, y * 1.3).addScaledVector(along, z).normalize().toArray(nor, k * 3);
      ao[k] = ao[base] * (0.72 + y * 0.28);
      track[k++] = track[base] * 0.34;
    }
    for (let j = 0; j < SIDES; j++) {
      const phi = (j + rand() * 0.45) * Math.PI * 2 / SIDES, x = Math.cos(phi), z = Math.sin(phi);
      const a = 0.82 + rand() * 0.3, b = 0.40 + rand() * 0.31;
      vertex(x * a, -0.19 + rand() * 0.24, z * a);
      vertex(x * b, 0.45 + rand() * 0.45, z * b);
    }
    vertex(0, 1, 0);
    vertex(0, -0.74, 0);
  }
}

// Topology is identical for every chunk at a given resolution. Reuse the
// typed arrays but give each mesh its own disposable GPU attribute.
const indices = new Map();
function bandIndex(nr, nc, fine) {
  if (!indices.has(fine)) {
    const idx = [];
    for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
      const a = r * nc + c, b = a + 1, d = a + nc, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    for (let edge = 0; edge < 2; edge++) for (let c = 0; c < nc - 1; c++) {
      const a = edge * (nr - 1) * nc + c, b = (nr + edge) * nc + c;
      idx.push(a, b, a + 1, a + 1, b, b + 1, a, a + 1, b, a + 1, b + 1, b);
    }
    if (fine) for (let i = 0; i < CHIPS; i++) {
      const start = (nr + 2) * nc + i * CHIP_VERTS, cap = start + SIDES * 2;
      for (let j = 0; j < SIDES; j++) {
        const a = start + j * 2, b = start + ((j + 1) % SIDES) * 2;
        idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, cap, b, a, cap + 1);
      }
    }
    const Index = (nr + 2) * nc + (fine ? CHIPS * CHIP_VERTS : 0) > 65535 ? Uint32Array : Uint16Array;
    indices.set(fine, new Index(idx));
  }
  return new THREE.BufferAttribute(indices.get(fine), 1);
}

// Incremental jobs stream the close trail ahead of the player. Equal samples
// on shared rows (including a neighbourhood past the ends) prevent seams.
function* bandChunkJob(s0, fine, mat, out, rail) {
  const cols = fine ? COLS_FINE : COLS_LO;
  const ds = fine ? 0.025 : 0.25;
  const nc = cols.length, nr = CHUNK / ds + 1, halo = fine ? 10 : 1;
  const nv = nr * nc, sk = 2 * nc;
  const count = nv + sk + (fine ? CHIPS * CHIP_VERTS : 0);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  const ao = new Float32Array(count), track = new Float32Array(count);
  const course = fine && s0 < FINISH && s0 + CHUNK > START && new Uint8Array(count * 4);
  const H = new Float32Array((nr + halo * 2) * nc);
  const sample = { track: 0 };
  for (let r = -halo; r < nr + halo; r++) {
    const s = s0 + r * ds, cx = crestX(s);
    for (let c = 0; c < nc; c++) {
      H[(r + halo) * nc + c] = ridgeH(cx + cols[c], -s, sample);
      if (r >= 0 && r < nr) track[r * nc + c] = sample.track;
    }
    if (r % 6 === 5) yield;
  }
  // Occlusion at three scales, from a small broken edge to the full trough.
  function cavity(j, c, step) {
    const dc = Math.min(step, c, nc - c - 1);
    const sum = H[j - dc] + H[j + dc] + H[j - nc * step] + H[j + nc * step];
    const span = (cols[c + dc] - cols[c - dc]) * 0.5 + step * ds;
    return Math.max(0, (sum - H[j] * 4) / (2 * span));
  }
  for (let r = 0; r < nr; r++) {
    const s = s0 + r * ds, cx = crestX(s), dxds = (crestX(s + ds) - crestX(s - ds)) / (2 * ds);
    if (course && s > START && s < FINISH) surfaceRow(course, r, s);
    for (let c = 0; c < nc; c++) {
      const i = r * nc + c, j = i + halo * nc;
      pos[i * 3] = cx + cols[c]; pos[i * 3 + 1] = H[j]; pos[i * 3 + 2] = -s;
      const c0 = Math.max(0, c - 1), c1 = Math.min(nc - 1, c + 1);
      const dhx = (H[j + c1 - c] - H[j + c0 - c]) / (cols[c1] - cols[c0]);
      const dhs = (H[j + nc] - H[j - nc]) / (2 * ds);
      // Cross the two surface tangents (1, dhx, 0) and (dxds, dhs, -1).
      const nx = -dhx, nz = dhs - dhx * dxds, l = Math.sqrt(nx * nx + 1 + nz * nz);
      nor[i * 3] = nx / l; nor[i * 3 + 1] = 1 / l; nor[i * 3 + 2] = nz / l;
      const shade = fine ? 0.46 * cavity(j, c, 2) + 0.44 * cavity(j, c, 5) + 0.44 * cavity(j, c, 10) : 0.66 * cavity(j, c, 1);
      ao[i] = Math.max(0.38, 1 - shade / Math.sqrt(l));
    }
    // Stitch to the actual flank triangles. Re-evaluating the analytic
    // surface between widely spaced rows leaves visible slits at grazing angles.
    const t = (s - RIBBON.s0) / RIBBON.ds;
    const row = Math.min(Math.floor(t), rail.length / 10 - 2), f = t - row;
    for (let side = 0; side < 2; side++) {
      const j = row * 10 + side * 5, i = r * nc + side * (nc - 1);
      pos[i * 3] = lerp(rail[j], rail[j + 10], f);
      pos[i * 3 + 1] = lerp(rail[j + 1], rail[j + 11], f);
      for (let a = 0; a < 3; a++) nor[i * 3 + a] = lerp(rail[j + 2 + a], rail[j + 12 + a], f);
      ao[i] = 1;
    }
    if (r % 20 === 19) yield;
  }
  // Seal the junction between adjacent chunks of different resolutions.
  let k = nv;
  for (let edge = 0; edge < 2; edge++) for (let c = 0; c < nc; c++, k++) {
    const i = edge * (nr - 1) * nc + c;
    pos.copyWithin(k * 3, i * 3, i * 3 + 3);
    nor.copyWithin(k * 3, i * 3, i * 3 + 3);
    pos[k * 3 + 1] -= 0.45;
    ao[k] = ao[i] * 0.8;
    track[k] = track[i];
    if (course) course.copyWithin(k * 4, i * 4, i * 4 + 4);
  }
  if (fine) {
    yield;
    addChips(s0, nr, ds, pos, nor, ao, track, k);
    yield;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aAo', new THREE.BufferAttribute(ao, 1));
  g.setAttribute('aTrack', new THREE.BufferAttribute(track, 1));
  // Leave the loose chips snow-white even on the glassiest stretches.
  if (course) g.setAttribute('aCourse', new THREE.BufferAttribute(course, 4, true));
  g.setIndex(bandIndex(nr, nc, fine));
  g.computeBoundingSphere(); g.computeBoundingBox();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
  out.mesh = m;
}

export class CrestBand {
  constructor(group, matFine, matLo, rail) {
    this.rail = rail;
    this.group = group; this.matFine = matFine; this.matLo = matLo;
    this.lo = new Map(); this.fine = new Map(); this.jobs = [];
    for (let s0 = RIBBON.s0; s0 < RIBBON.s1; s0 += CHUNK) { const o = {}; const it = bandChunkJob(s0, false, matLo, o, rail); while (!it.next().done); group.add(o.mesh); this.lo.set(s0, o.mesh); }
  }
  key(s) { return RIBBON.s0 + Math.floor((s - RIBBON.s0) / CHUNK) * CHUNK; }
  // keep fine chunks around s; budgetMs bounds the work per frame (Infinity = synchronous)
  update(s, budgetMs = 3) {
    const current = this.key(s);
    if (this.current !== current) {
      this.current = current;
      const start = Math.max(RIBBON.s0, current - 2 * CHUNK), end = Math.min(RIBBON.s1, current + 4 * CHUNK);
      // Drop unfinished work immediately when respawning at a distant belay.
      this.jobs = this.jobs.filter(job => job.k >= start && job.k < end);
      for (let k = start; k < end; k += CHUNK) {
        if (this.fine.has(k) || this.jobs.some(job => job.k === k)) continue;
        const o = {};
        this.jobs.push({ k, o, it: bandChunkJob(k, true, this.matFine, o, this.rail) });
      }
      this.jobs.sort((a, b) => Math.abs(a.k - current) - Math.abs(b.k - current));
      for (const [k, m] of this.fine) if (k < start || k >= end) {
        this.group.remove(m); m.geometry.dispose(); this.fine.delete(k);
        this.lo.get(k).visible = true;
      }
    }
    const t0 = performance.now();
    while (this.jobs.length && performance.now() - t0 < budgetMs) {
      const j = this.jobs[0];
      if (j.it.next().done) {
        this.jobs.shift(); this.fine.set(j.k, j.o.mesh); this.group.add(j.o.mesh);
        const lo = this.lo.get(j.k); if (lo) lo.visible = false;
      }
    }
  }
  get pending() { return this.jobs.length; }
}

function colD(n) { // flank spacing from the band edge outward: decimetres near the crest, hundreds of metres at the base
  const t = n / RIBBON.half;
  return BAND + (RIBBON.maxD - BAND) * Math.expm1(t * 6.8) / Math.expm1(6.8);
}

export function buildWorld(scene, tier) {
  const group = new THREE.Group();
  scene.add(group);
  const ridgeMat = makeTerrainMaterial(1, false, true);
  const farMat = makeTerrainMaterial(0, false);
  const bandMat = makeTerrainMaterial(1, true);

  // ---------- flank ribbons (left + right of the crest band) ----------
  const nH = RIBBON.half + 1, cols = nH * 2;
  const dCols = new Float32Array(cols);
  for (let c = 0; c < nH; c++) { dCols[nH - 1 - c] = -colD(c); dCols[nH + c] = colD(c); }
  const rows = Math.round((RIBBON.s1 - RIBBON.s0) / RIBBON.ds) + 1;
  const P = new Float32Array(rows * cols * 3);
  for (let r = 0; r < rows; r++) {
    const s = RIBBON.s0 + r * RIBBON.ds, z = -s, cx = crestX(s);
    for (let c = 0; c < cols; c++) {
      const x = cx + dCols[c], i = (r * cols + c) * 3;
      P[i] = x; P[i + 1] = heightAt(x, z); P[i + 2] = z;
    }
  }
  const N = new Float32Array(rows * cols * 3);
  // Two xyz normals and two xy positions per row, shared by both levels of detail.
  const rail = new Float32Array(rows * 10);
  const ta = new THREE.Vector3(), tb = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1);
    const c0 = c === nH ? c : Math.max(0, c - 1);
    const c1 = c === nH - 1 ? c : Math.min(cols - 1, c + 1);
    const a = (r0 * cols + c) * 3, b = (r1 * cols + c) * 3, e = (r * cols + c0) * 3, f = (r * cols + c1) * 3;
    ta.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
    tb.set(P[f] - P[e], P[f + 1] - P[e + 1], P[f + 2] - P[e + 2]);
    nn.crossVectors(tb, ta).normalize(); if (nn.y < 0) nn.negate();
    const i = (r * cols + c) * 3; N[i] = nn.x; N[i + 1] = nn.y; N[i + 2] = nn.z;
    if (c === nH - 1 || c === nH) {
      const j = r * 10 + (c === nH ? 5 : 0);
      rail[j] = P[i]; rail[j + 1] = P[i + 1]; nn.toArray(rail, j + 2);
    }
  }
  const CH = 40; // rows per chunk
  for (let r0 = 0; r0 < rows - 1; r0 += CH) {
    const r1 = Math.min(rows - 1, r0 + CH), nr = r1 - r0 + 1;
    const pos = new Float32Array(nr * cols * 3), nor = new Float32Array(nr * cols * 3);
    pos.set(P.subarray(r0 * cols * 3, (r1 + 1) * cols * 3)); nor.set(N.subarray(r0 * cols * 3, (r1 + 1) * cols * 3));
    const idx = [];
    for (let r = 0; r < nr - 1; r++) for (let c = 0; c < cols - 1; c++) {
      if (c === nH - 1) continue;
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    // Negative aTrack blends smoothly from snow into the steeper rock faces.
    const track = new Float32Array(nr * cols);
    for (let i = 0; i < track.length; i++) track[i] = -smooth(BAND, 16, Math.abs(dCols[i % cols]));
    g.setAttribute('aTrack', new THREE.BufferAttribute(track, 1));
    g.setAttribute('aAo', new THREE.BufferAttribute(new Float32Array(nr * cols).fill(1), 1));
    g.setIndex(idx);
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, ridgeMat);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }

  // ---------- valley and glacier beyond the detailed ribbon ----------
  const seg = tier === 'low' ? 200 : 280;
  const grid = new THREE.PlaneGeometry(15000, 15000, seg, seg);
  grid.rotateX(-Math.PI / 2); grid.translate(0, 0, -400);
  const pa = grid.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), z = pa.getZ(i), s = -z;
    const under = smooth(RIBBON.s0, RIBBON.s0 + 80, s) * smooth(RIBBON.s1, RIBBON.s1 - 80, s);
    const inset = smooth(RIBBON.maxD, RIBBON.maxD - 220, Math.abs(x - crestX(s)));
    pa.setY(i, heightAt(x, z) - 180 * under * inset);
  }
  grid.computeVertexNormals();
  group.add(new THREE.Mesh(grid, farMat));

  // ---------- marker wands, belay stakes and summit cross ----------
  const wandMat = hazeProp(new THREE.MeshStandardMaterial({ color: 0x924433, roughness: 0.5 }));
  const flagMat = hazeProp(new THREE.MeshStandardMaterial({ color: 0xbc7344, roughness: 0.7, side: THREE.DoubleSide }));
  const wandGeo = new THREE.CylinderGeometry(0.012, 0.014, 1.25, 6); wandGeo.translate(0, 0.5, 0);
  const flagGeo = new THREE.PlaneGeometry(0.14, 0.08); flagGeo.translate(0.07, 1.02, 0);
  const wands = [];
  for (const [i, s] of BELAYS.entries()) {
    const side = i % 2 ? 1 : -1;
    const x = crestX(s) + side * (crestW(s) * 0.55 + 0.1), z = -s;
    wands.push([x, heightAt(x, z) - 0.15, z, s]);
  }
  const wi = new THREE.InstancedMesh(wandGeo, wandMat, wands.length), fi = new THREE.InstancedMesh(flagGeo, flagMat, wands.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  wands.forEach((w, i) => {
    e.set(0.045 * Math.sin(i * 8), pathYaw(w[3]) + 1.2, 0.06 * Math.cos(i * 4)); q.setFromEuler(e);
    M.compose(new THREE.Vector3(w[0], w[1], w[2]), q, new THREE.Vector3(1, 1, 1));
    wi.setMatrixAt(i, M); fi.setMatrixAt(i, M);
  });
  wi.castShadow = true; fi.castShadow = true;
  group.add(wi, fi);

  const steel = hazeProp(new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 1, roughness: 0.35 }));
  const cross = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.2, 0.12), steel); post.position.y = 1.6;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.11, 0.11), steel); bar.position.y = 2.35;
  cross.add(post, bar);
  const sx = crestX(SUMMIT_S) + 1.2, sz = -SUMMIT_S - 1.5;
  cross.position.set(sx, heightAt(sx, sz) - 0.2, sz); cross.rotation.y = pathYaw(SUMMIT_S) + 0.3;
  cross.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  group.add(cross);

  const band = new CrestBand(group, bandMat, ridgeMat, rail);
  return { group, ridgeMat, farMat, bandMat, band };
}

