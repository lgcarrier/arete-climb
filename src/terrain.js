// Builds the ridge ribbon (dense near the crest), the valley + peak ring, marker wands and the summit cross.
import * as THREE from 'three';
import { heightAt, crestX, crestY, crestW, SUMMIT_S, pathYaw, normalAt } from './world.js';
import { makeTerrainMaterial, hazeProp } from './shaders.js';
import { smooth } from './noise.js';

export const RIBBON = { s0: -160, s1: 900, ds: 1.0, half: 70, maxD: 1400 };

function colD(n) { // non-uniform lateral spacing: centimetres on the crest, hundreds of metres at the base
  const t = n / RIBBON.half;
  return 0.07 * n + (RIBBON.maxD - 0.07 * RIBBON.half) * Math.pow(t, 3.2);
}

export function buildWorld(scene, tier) {
  const group = new THREE.Group();
  scene.add(group);
  const ridgeMat = makeTerrainMaterial(1);
  const farMat = makeTerrainMaterial(0);

  // ---------- ridge ribbon ----------
  const cols = RIBBON.half * 2 + 1;
  const dCols = new Float32Array(cols);
  for (let c = 0; c < cols; c++) { const n = c - RIBBON.half; dCols[c] = Math.sign(n) * colD(Math.abs(n)); }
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
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, ridgeMat);
    m.castShadow = true; m.receiveShadow = true;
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
      let y = heightAt(x, z);
      if (s > RIBBON.s0 + 20 && s < RIBBON.s1 - 20) { // tuck under the detailed ribbon
        const a = Math.abs(x - crestX(s));
        y -= 40 * (1 - smooth(RIBBON.maxD - 200, RIBBON.maxD - 20, a));
      }
      if (hole) { const e = Math.max(Math.abs(x), Math.abs(z + 400)); y -= 260 * (1 - smooth(MID / 2 - 500, MID / 2 - 60, e)); }
      pa.setY(i, y);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, farMat); m.receiveShadow = false; group.add(m);
  };
  grid(MID, tier === 'low' ? 260 : 380, false);
  grid(64000, tier === 'low' ? 180 : 240, true);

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

  return { group, ridgeMat, farMat };
}

// ---------- carved footprints ----------
function makePrintTextures() {
  const W = 64, H = 160;
  const h = new Float32Array(W * H);
  const sole = (u, v) => { // u in [-1,1], v in [0,1] (toe at 0)
    const fore = 1 - Math.hypot(u / 0.86, (v - 0.3) / 0.3);
    const heel = 1 - Math.hypot(u / 0.72, (v - 0.8) / 0.19);
    const arch = 1 - Math.hypot(u / 0.62, (v - 0.56) / 0.2);
    return Math.max(fore, heel, arch);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x / (W - 1)) * 2 - 1, v = y / (H - 1);
    const sh = sole(u * 1.12, (v - 0.5) * 1.12 + 0.5);
    let d = -smooth(-0.05, 0.18, sh);                         // carved depression
    const lug = (Math.sin(v * 70) * Math.sin(u * 9 + v * 6)) > 0.35 ? 0.12 : 0;
    d += lug * smooth(0.1, 0.3, sh);                          // lug pattern
    const pts = [[-0.55, 0.12], [0.55, 0.12], [-0.6, 0.32], [0.6, 0.32], [-0.5, 0.5], [0.5, 0.5], [-0.45, 0.76], [0.45, 0.76], [0, 0.02], [-0.3, 0.02], [0.3, 0.02]];
    for (const [px, py] of pts) { const r = Math.hypot((u - px) * 1.0, (v - py) * 2.6); d -= 0.35 * smooth(0.12, 0.0, r); } // crampon spike holes
    d += 0.12 * smooth(-0.24, -0.04, sh) * (1 - smooth(-0.04, 0.06, sh)); // kicked-up rim
    h[y * W + x] = d;
  }
  const cMap = document.createElement('canvas'); cMap.width = W; cMap.height = H;
  const cNor = document.createElement('canvas'); cNor.width = W; cNor.height = H;
  const iA = cMap.getContext('2d').createImageData(W, H), iN = cNor.getContext('2d').createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, k = i * 4;
    const hx = h[y * W + Math.min(W - 1, x + 1)] - h[y * W + Math.max(0, x - 1)];
    const hy = h[Math.min(H - 1, y + 1) * W + x] - h[Math.max(0, y - 1) * W + x];
    let nx = -hx * 3.2, ny = hy * 3.2, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    iN.data[k] = (nx * 0.5 + 0.5) * 255; iN.data[k + 1] = (ny * 0.5 + 0.5) * 255; iN.data[k + 2] = (nz * 0.5 + 0.5) * 255; iN.data[k + 3] = 255;
    const depth = Math.max(0, -h[i]);
    const u = (x / (W - 1)) * 2 - 1, v = y / (H - 1);
    const sh = sole(u * 1.12, (v - 0.5) * 1.12 + 0.5);
    const a = smooth(-0.26, -0.05, sh);
    iA.data[k] = 255 * (1 - depth * 0.12); iA.data[k + 1] = 255 * (1 - depth * 0.08); iA.data[k + 2] = 255 * (1 - depth * 0.02); iA.data[k + 3] = 255 * a * 0.92;
  }
  cMap.getContext('2d').putImageData(iA, 0, 0); cNor.getContext('2d').putImageData(iN, 0, 0);
  const map = new THREE.CanvasTexture(cMap); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cNor);
  return { map, normalMap };
}

export class Footprints {
  constructor(scene) {
    const { map, normalMap } = makePrintTextures();
    const mat = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1.1, 1.1), color: new THREE.Color(0.84, 0.87, 0.93), transparent: true, depthWrite: false, roughness: 0.48, metalness: 0, envMapIntensity: 1.25 });
    const geo = new THREE.PlaneGeometry(0.135, 0.32); geo.rotateX(-Math.PI / 2);
    this.trail = [];
    for (let s = RIBBON.s0 + 10, i = 0; s < SUMMIT_S - 2; s += 0.37 + Math.sin(i * 1.7) * 0.04, i++) this.trail.push([s, (i % 2 ? 1 : -1) * 0.1 + Math.sin(i * 2.3) * 0.03, i]);
    this.max = this.trail.length + 400;
    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    this.M = new THREE.Matrix4(); this.n = 0;
    for (const [s, l, i] of this.trail) this._set(this.n++, crestX(s) + l, -s, pathYaw(s) + Math.sin(i * 3.1) * 0.12);
    this.base = this.n; this.ring = 0;
    this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }
  _set(i, x, z, yaw) {
    const [nx, ny, nz] = normalAt(x, z, 0.06);
    const n = new THREE.Vector3(nx, ny, nz);
    const f0 = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const f = f0.sub(n.clone().multiplyScalar(f0.dot(n))).normalize();
    const r = new THREE.Vector3().crossVectors(f, n);
    this.M.makeBasis(r, n, f.clone().negate());
    this.M.setPosition(x + nx * 0.012, heightAt(x, z) + 0.012, z + nz * 0.012);
    this.mesh.setMatrixAt(i, this.M);
  }
  stamp(x, z, yaw) {
    const i = this.base + this.ring; this.ring = (this.ring + 1) % 400;
    this._set(i, x, z, yaw);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
