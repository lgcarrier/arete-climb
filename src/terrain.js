// Builds the ridge: a streamed, densely sculpted crest band (boot trench, berms, clods) with LODs,
// coarse flank ribbons either side, the valley, marker wands and the summit cross.
import * as THREE from 'three';
import { heightAt, baseHeightAt, crestX, crestY, crestW, SUMMIT_S, pathYaw, normalAt, PEAKS, peakH } from './world.js';
import { makeTerrainMaterial, hazeProp } from './shaders.js';
import { smooth } from './noise.js';

export const RIBBON = { s0: -160, s1: 900, ds: 1.0, half: 60, maxD: 1400 };
export const BAND = 3.6;          // half-width of the sculpted crest band (m)
const CHUNK = 12;                 // band chunk length along the crest (m)

function bandCols(fine) {
  const c = [];
  if (fine) { // 2.5 cm across the crest so every boot post-hole is real geometry
    for (let d = -BAND; d < -2.0 - 1e-6; d += 0.1) c.push(d);
    for (let i = -40; i < -20; i++) c.push(i * 0.05);
    for (let i = -40; i <= 40; i++) c.push(i * 0.025);
    for (let i = 21; i <= 40; i++) c.push(i * 0.05);
    for (let d = 2.1; d <= BAND + 1e-6; d += 0.1) c.push(d);
  } else for (let d = -BAND; d <= BAND + 1e-6; d += 0.2) c.push(d);
  return c;
}
const COLS_FINE = bandCols(true), COLS_LO = bandCols(false);

// Incremental grid builder so a fine chunk never stalls a frame.
function* bandChunkJob(s0, s1, ds, cols, mat, out) {
  const nc = cols.length, nr = Math.round((s1 - s0) / ds) + 1, R = nr + 2; // +1 row each end for normals
  const H = new Float32Array(R * nc);
  for (let r = 0; r < R; r++) {
    const s = s0 + (r - 1) * ds, cx = crestX(s);
    for (let c = 0; c < nc; c++) H[r * nc + c] = heightAt(cx + cols[c], -s);
    if (r % 6 === 5) yield;
  }
  const nv = nr * nc, sk = 2 * nc + 2 * nr; // + skirts
  const pos = new Float32Array((nv + sk) * 3), nor = new Float32Array((nv + sk) * 3), ao = new Float32Array(nv + sk);
  const K = ds < 0.05 ? 4 : ds < 0.2 ? 3 : 1;
  for (let r = 0; r < nr; r++) {
    const R0 = r + 1, s = s0 + r * ds, cx = crestX(s), dcx = crestX(s + ds) - crestX(s - ds);
    for (let c = 0; c < nc; c++) {
      const i = r * nc + c, h = H[R0 * nc + c];
      pos[i * 3] = cx + cols[c]; pos[i * 3 + 1] = h; pos[i * 3 + 2] = -s;
      const c0 = Math.max(0, c - 1), c1 = Math.min(nc - 1, c + 1);
      const dx = cols[c1] - cols[c0], dhx = (H[R0 * nc + c1] - H[R0 * nc + c0]) / dx;
      const dhs = (H[(R0 + 1) * nc + c] - H[(R0 - 1) * nc + c]) / (2 * ds);
      // tangents: along x: (1, dhx, 0); along s (world -z): (dcx/2ds, dhs, -1)
      const ax = 1, ay = dhx, az = 0, bx = dcx / (2 * ds), by = dhs, bz = -1;
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const l = Math.hypot(nx, ny, nz); nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
      // cavity AO from the local neighbourhood
      let sum = 0, n = 0;
      for (let rr = -K; rr <= K; rr++) { const RR = Math.min(R - 1, Math.max(0, R0 + rr)); for (let cc = -K; cc <= K; cc++) { const C = Math.min(nc - 1, Math.max(0, c + cc)); sum += H[RR * nc + C]; n++; } }
      ao[i] = Math.min(1, Math.max(0.3, 1 + (h - sum / n) * (ds < 0.05 ? 4.2 : ds < 0.2 ? 2.5 : 1.6)));
    }
    if (r % 20 === 19) yield;
  }
  // skirts: duplicate border vertices 0.45 m lower
  let k = nv; const skirtOf = [];
  const addSkirt = (i) => { pos[k * 3] = pos[i * 3]; pos[k * 3 + 1] = pos[i * 3 + 1] - 0.45; pos[k * 3 + 2] = pos[i * 3 + 2]; nor[k * 3] = nor[i * 3]; nor[k * 3 + 1] = nor[i * 3 + 1]; nor[k * 3 + 2] = nor[i * 3 + 2]; ao[k] = ao[i] * 0.8; return k++; };
  const idx = [];
  for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) { const a = r * nc + c, b = a + 1, d = a + nc, e = d + 1; idx.push(a, b, d, b, e, d); }
  const strip = (list) => { const sk2 = list.map(addSkirt); for (let j = 0; j < list.length - 1; j++) idx.push(list[j], sk2[j], list[j + 1], list[j + 1], sk2[j], sk2[j + 1], list[j], list[j + 1], sk2[j], list[j + 1], sk2[j + 1], sk2[j]); };
  strip(Array.from({ length: nc }, (_, c) => c));
  strip(Array.from({ length: nc }, (_, c) => (nr - 1) * nc + c));
  strip(Array.from({ length: nr }, (_, r) => r * nc));
  strip(Array.from({ length: nr }, (_, r) => r * nc + nc - 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, k * 3), 3));
  g.setAttribute('aAo', new THREE.BufferAttribute(ao.subarray(0, k), 1));
  g.setIndex(nv + sk > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
  out.mesh = m;
}

export class CrestBand {
  constructor(group, matFine, matLo) {
    this.group = group; this.matFine = matFine; this.matLo = matLo;
    this.lo = new Map(); this.fine = new Map(); this.jobs = [];
    for (let s0 = RIBBON.s0; s0 < RIBBON.s1; s0 += CHUNK) { const o = {}; const it = bandChunkJob(s0, s0 + CHUNK, 0.5, COLS_LO, matLo, o); while (!it.next().done); group.add(o.mesh); this.lo.set(s0, o.mesh); }
  }
  key(s) { return RIBBON.s0 + Math.floor((s - RIBBON.s0) / CHUNK) * CHUNK; }
  // keep fine chunks around s; budgetMs bounds the work per frame (Infinity = synchronous)
  update(s, budgetMs = 6) {
    const want = new Set();
    for (let q = s - 14; q < s + 50; q += CHUNK) { const k = this.key(q); if (k >= RIBBON.s0 && k < RIBBON.s1) want.add(k); }
    want.add(this.key(s + 50));
    for (const k of want) if (!this.fine.has(k) && !this.jobs.some((j) => j.k === k)) { const o = {}; this.jobs.push({ k, o, it: bandChunkJob(k, k + CHUNK, 0.035, COLS_FINE, this.matFine, o) }); }
    this.jobs.sort((a, b) => Math.abs(a.k + CHUNK / 2 - s) - Math.abs(b.k + CHUNK / 2 - s));
    const t0 = performance.now();
    while (this.jobs.length && performance.now() - t0 < budgetMs) {
      const j = this.jobs[0];
      if (j.it.next().done) {
        this.jobs.shift(); this.fine.set(j.k, j.o.mesh); this.group.add(j.o.mesh);
        const lo = this.lo.get(j.k); if (lo) lo.visible = false;
      }
    }
    for (const [k, m] of this.fine) if (k < s - 30 || k > s + 70) { this.group.remove(m); m.geometry.dispose(); this.fine.delete(k); const lo = this.lo.get(k); if (lo) lo.visible = true; }
  }
  get pending() { return this.jobs.length; }
}

function colD(n) { // flank spacing from the band edge outward: decimetres near the crest, hundreds of metres at the base
  const t = n / RIBBON.half;
  return BAND + 0.12 * n + (RIBBON.maxD - BAND - 0.12 * RIBBON.half) * Math.pow(t, 3.0);
}

export function buildWorld(scene, tier) {
  const group = new THREE.Group();
  scene.add(group);
  const ridgeMat = makeTerrainMaterial(1, false);
  const farMat = makeTerrainMaterial(0, false);
  const bandMat = makeTerrainMaterial(1, true);
  const bandLoMat = makeTerrainMaterial(1, false, true);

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
      P[i] = x; P[i + 1] = baseHeightAt(x, z); P[i + 2] = z;
    }
  }
  const N = new Float32Array(rows * cols * 3);
  const ta = new THREE.Vector3(), tb = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1), c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1);
    const a = (r0 * cols + c) * 3, b = (r1 * cols + c) * 3, e = (r * cols + c0) * 3, f = (r * cols + c1) * 3;
    ta.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
    tb.set(P[f] - P[e], P[f + 1] - P[e + 1], P[f + 2] - P[e + 2]);
    nn.crossVectors(tb, ta).normalize(); if (nn.y < 0) nn.negate();
    const i = (r * cols + c) * 3; N[i] = nn.x; N[i + 1] = nn.y; N[i + 2] = nn.z;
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
    g.setIndex(idx);
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, ridgeMat);
    m.castShadow = true; m.receiveShadow = true; m.layers.enable(2); // layer 2 = mountain-shadow occluders
    group.add(m);
  }

  // ---------- valley + glacier (mid grid) and the peak ring (far grid) ----------
  const MID = 15000;
  const grid = (size, seg, hole) => {
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2); g.translate(0, 0, -400);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), z = pa.getZ(i), s = -z;
      let y = baseHeightAt(x, z);
      if (s > RIBBON.s0 + 20 && s < RIBBON.s1 - 20) { // tuck under the detailed ribbon
        const a = Math.abs(x - crestX(s));
        y -= 40 * (1 - smooth(RIBBON.maxD - 200, RIBBON.maxD - 20, a));
      }
      if (hole) { const e = Math.max(Math.abs(x), Math.abs(z + 400)); y -= 260 * (1 - smooth(MID / 2 - 500, MID / 2 - 60, e)); }
      pa.setY(i, y);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, farMat); m.receiveShadow = false; m.layers.enable(2); group.add(m);
  };
  grid(MID, tier === 'low' ? 260 : 380, false);

  // ---------- towering neighbour peaks: own dense meshes, intersecting the valley ----------
  const peakTris = [];
  for (const p of PEAKS) {
    const size = p.R * 2.9, seg = tier === 'low' ? 160 : 256;
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2); g.translate(p.x, 0, p.z);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) { const y = peakH(p, pa.getX(i), pa.getZ(i)); pa.setY(i, y < -1600 ? -1600 : y); }
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, farMat); m.receiveShadow = false; m.layers.enable(2); m.name = 'peak-' + p.name;
    group.add(m); peakTris.push(seg * seg * 2);
  }

  // ---------- marker wands, belay stakes and summit cross ----------
  const wandMat = hazeProp(new THREE.MeshStandardMaterial({ color: 0xd2491c, roughness: 0.5 }));
  const flagMat = hazeProp(new THREE.MeshStandardMaterial({ color: 0xf1c21b, roughness: 0.7, side: THREE.DoubleSide }));
  const wandGeo = new THREE.CylinderGeometry(0.012, 0.014, 1.25, 6); wandGeo.translate(0, 0.5, 0);
  const flagGeo = new THREE.PlaneGeometry(0.22, 0.14); flagGeo.translate(0.11, 1.02, 0);
  const wands = [];
  for (let s = 8; s < SUMMIT_S - 4; s += 24) {
    const side = (Math.floor(s / 24) % 2 ? 1 : -1);
    const x = crestX(s) + side * (crestW(s) * 0.55 + 0.1), z = -s;
    wands.push([x, heightAt(x, z) - 0.15, z, s]);
  }
  const wi = new THREE.InstancedMesh(wandGeo, wandMat, wands.length), fi = new THREE.InstancedMesh(flagGeo, flagMat, wands.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  wands.forEach((w, i) => {
    e.set((Math.random() - 0.5) * 0.12, pathYaw(w[3]) + 1.2, (Math.random() - 0.5) * 0.12); q.setFromEuler(e);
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

  const band = new CrestBand(group, bandMat, bandLoMat);
  return { group, ridgeMat, farMat, bandMat, band, peakTris };
}

