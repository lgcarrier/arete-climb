// Path-space climbing arm with a world-space tool anchor. Legs, articulated
// boots and the shadow-only torso share the feet and eye from the simulation.
import { AXE_LENGTH, buildAxe, WRIST } from './ice-axe.js';
import * as THREE from 'three';
import { noise2 } from './noise.js';
import { selfLit } from './shaders.js';

const UP = new THREE.Vector3(0, 1, 0);
const sq = (v) => v * v;
const shinRadius = t => 0.056 + 0.02 * (1 - t) ** 3 + 0.006 * Math.exp(-sq((t - 0.55) / 0.15));
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// A glance leaves the shoulders still. For a full turn the torso follows
// the gaze, while crampon and ice-axe contacts remain in world space.
function torsoTurn(yaw) {
  const angle = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  return angle * sm(0.5, 1.35, Math.abs(angle));
}
function seg(mesh, a, b) { // orient a unit Y-shape between a and b
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  mesh.scale.set(1, len, 1);
}

// Organic fabric tube, unit length on Y (-0.5..0.5). r0 bottom, r1 top. Folds bunch near 'bunch'; 'creases' adds
// sharp compression rings (elbow / knee); 'seams' carves stitched grooves at given angles.
function fabricTube({ r0, r1, ax = 1.12, az = 0.9, seg: S = 48, rings = 84, fold = 0.05, bunch = 0.85, seed = 1, uvRep = [2, 1.5], bulge = 0, creases = [], seams = [], taper = null, panel = false }) {
  const pos = [], uv = [], idx = [], colors = [];
  const orange = new THREE.Color(0xf47d32), red = new THREE.Color(0x9c3226);
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= S; i++) {
      const u = i / S, th = i === S ? 0 : u * Math.PI * 2;
      let r = (taper ? taper(t) : THREE.MathUtils.lerp(r0, r1, t)) * (1 + bulge * Math.sin(Math.PI * t));
      const env = 0.35 + 0.65 * Math.exp(-((t - bunch) * (t - bunch)) / 0.05);
      const w = Math.sin(t * Math.PI * 13 + 1.8 * Math.sin(th * 2 + t * 6 + seed) + seed) * 0.55 + noise2(Math.cos(th) * 1.3 + seed * 7, Math.sin(th) * 1.3 + t * 11) * 0.6;
      r *= 1 + fold * env * w + 0.012 * noise2(th * 3 + seed, t * 34) + 0.004 * noise2(th * 9, t * 90 + seed);
      for (const c of creases) { // diagonal compression folds on the inner side
        const side = 0.5 + 0.5 * Math.cos(th - (c.ang || 0));
        const k = Math.sin((t - c.t) * Math.PI * (c.n || 5) / c.w + th * 0.6) * Math.exp(-((t - c.t) * (t - c.t)) / (c.w * c.w));
        r *= 1 + (c.a || 0.08) * k * side;
      }
      for (const sa of seams) { let d = Math.abs(((th - sa + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI); r *= 1 - 0.035 * Math.exp(-(d * d) / 0.0012) + 0.012 * Math.exp(-((d - 0.06) * (d - 0.06)) / 0.0015); }
      pos.push(Math.cos(th) * r * ax, t - 0.5, Math.sin(th) * r * az);
      uv.push(u * uvRep[0], t * uvRep[1]);
      if (panel) {
        const k = sm(0.44, 0.5, Math.sin(th));
        const tone = orange.clone().lerp(red, k);
        const sun = t > 0.88 ? 1 - sm(0.88, 0.92, t) * 0.56 : 1;
        tone.multiplyScalar(sun * (0.95 + 0.045 * w + 0.036 * noise2(t * 34, Math.sin(th) * 3)));
        colors.push(...tone.toArray());
      }
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (panel) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Close the ends, including the shoulder and waist seen when looking down.
  for (let i = 1; i < S - 1; i++) {
    const o = rings * (S + 1);
    idx.push(0, i, i + 1, o, o + i + 1, o + i);
  }
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Sweep a circle (radius fn of t, optional x/y squash) along a curve; closed caps collapse where r -> 0.
function sweep(curve, rf, { tub = 48, rad = 16, sx = 1, sy = 1, closed = false } = {}) {
  const fr = curve.computeFrenetFrames(tub, closed);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3(), V = new THREE.Vector3();
  for (let j = 0; j <= tub; j++) {
    const t = j / tub; curve.getPointAt(closed ? t % 1 : t, P);
    const N = fr.normals[j % (closed ? tub : tub + 1)] || fr.normals[tub], B = fr.binormals[j % (closed ? tub : tub + 1)] || fr.binormals[tub];
    const r = rf(t);
    for (let i = 0; i <= rad; i++) {
      const th = (i / rad) * Math.PI * 2, c = Math.cos(th) * sx, s = Math.sin(th) * sy;
      V.set(N.x * c + B.x * s, N.y * c + B.y * s, N.z * c + B.z * s);
      pos.push(P.x + V.x * r, P.y + V.y * r, P.z + V.z * r);
      V.normalize(); nor.push(V.x, V.y, V.z); uv.push(t * 4, i / rad);
    }
  }
  for (let j = 0; j < tub; j++) for (let i = 0; i < rad; i++) { const a = j * (rad + 1) + i, b = a + 1, c = a + rad + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function roundedBox(w, h, d, r, segs = 3) {
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * r * 0.6), bevelEnabled: true, bevelSize: r * 0.6, bevelThickness: r * 0.6, bevelSegments: segs, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * r * 0.6) / 2); g.computeVertexNormals();
  return g;
}

// Batch the rigid pieces of a boot or the axe once, before their first draw.
// Keep separate pivots for the actual animated parts and leave instances intact.
function batchRigid(group) {
  const batches = new Map();
  for (const mesh of group.children) {
    if (!mesh.isMesh || mesh.isInstancedMesh) continue;
    if (!batches.has(mesh.material)) batches.set(mesh.material, []);
    batches.get(mesh.material).push(mesh);
  }
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue;
    const g = new THREE.BufferGeometry(), count = parts.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const index = [];
    for (const [name, attr] of Object.entries(parts[0].geometry.attributes)) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * attr.itemSize), attr.itemSize));
    }
    let offset = 0;
    for (const mesh of parts) {
      mesh.updateMatrix();
      const source = mesh.geometry.clone().applyMatrix4(mesh.matrix);
      for (const [name, attr] of Object.entries(g.attributes)) {
        attr.array.set(source.attributes[name].array, offset * attr.itemSize);
      }
      const idx = source.index, n = source.attributes.position.count;
      for (let i = 0; i < (idx ? idx.count : n); i++) index.push(offset + (idx ? idx.getX(i) : i));
      offset += n;
      group.remove(mesh);
    }
    g.setIndex(index);
    group.add(new THREE.Mesh(g, material));
  }
}

function texture(loader, url, srgb, rep) {
  const t = loader.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 4;
  return t;
}

// ---------- boot shell profile (local: +y up, -z toward the toe, sole top at y = 0.012) ----------
const BZ0 = 0.115, BZ1 = -0.205;
function bootW(z) {
  const u = (BZ0 - z) / (BZ0 - BZ1);
  const heel = Math.sqrt(Math.max(0, 1 - (Math.max(0, 0.13 - u) / 0.13) ** 2));
  const toe = Math.sqrt(Math.max(0, 1 - (Math.max(0, u - 0.78) / 0.22) ** 2));
  const body = 0.042 + 0.013 * sm(0.35, 0.68, u) - 0.005 * Math.exp(-sq((u - 0.4) / 0.1));
  return Math.max(0.003, body * heel * toe);
}
function bootT(z) {
  const u = (BZ0 - z) / (BZ0 - BZ1);
  let t = 0.15 + 0.03 * sm(0.0, 0.18, u);           // heel counter rising to the ankle
  t = THREE.MathUtils.lerp(t, 0.078, sm(0.28, 0.74, u)); // instep slope
  t = THREE.MathUtils.lerp(t, 0.062, sm(0.78, 0.92, u)); // toe box
  t -= 0.03 * sm(0.93, 1.0, u);
  return t;
}
function bootShellGeo(scale = 1, rise = 0, S = 64, R = 80) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= R; j++) {
    const v = j / R, z = BZ0 + (BZ1 - BZ0) * v, W = bootW(z) * scale, T = Math.max(0.026, bootT(z) + rise);
    const yb = 0.006, mid = (T + yb) / 2, half = (T - yb) / 2;
    for (let i = 0; i <= S; i++) {
      const th = (i / S) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const x = W * Math.sign(c) * Math.pow(Math.abs(c), 2 / 3.2);
      let y = mid + half * Math.sign(s) * Math.pow(Math.abs(s), s < 0 ? 2 / 7 : 2 / 2.3);
      // forefoot flex crease + molded panel ridges
      y -= s > 0.2 ? 0.004 * Math.exp(-sq((v - 0.63) / 0.025)) * s : 0;
      const xx = x * (1 + 0.02 * Math.exp(-sq((v - 0.45) / 0.04)) * Math.abs(c));
      pos.push(xx, y, z); uv.push(i / S * 2, v * 3);
    }
  }
  for (let j = 0; j < R; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function soleShape(k = 1.07) {
  const sh = new THREE.Shape(); const N = 40, pts = [];
  for (let i = 0; i <= N; i++) { const z = BZ0 + (BZ1 - BZ0) * (i / N); pts.push([bootW(z) * k + 0.002, z]); }
  sh.moveTo(pts[0][0], -pts[0][1]);
  for (const [x, z] of pts) sh.lineTo(x, -z);
  for (let i = N; i >= 0; i--) sh.lineTo(-pts[i][0], -pts[i][1]);
  sh.closePath(); return sh;
}

export class Body {
  constructor(scene, camera) {
    this.camera = camera;
    const loading = new THREE.LoadingManager();
    this.ready = new Promise((resolve, reject) => {
      loading.onLoad = resolve;
      loading.onError = url => reject(new Error('Missing gear map ' + url));
    });
    const tex = texture.bind(null, new THREE.TextureLoader(loading));
    const fabA = tex('./assets/fabric_albedo.jpg', true, 1), fabN = tex('./assets/fabric_normal.jpg', false, 1);
    const fabN2 = tex('./assets/fabric_normal.jpg', false, 3), fabN3 = tex('./assets/fabric_normal.jpg', false, 6);
    const glN = tex('./assets/glove_normal.jpg', false, 1.5);
    const glN2 = tex('./assets/glove_normal.jpg', false, 4);
    const L = (m) => selfLit(m);
    const jacket = L(new THREE.MeshPhysicalMaterial({ vertexColors: true, normalMap: fabN, normalScale: new THREE.Vector2(0.14, 0.14), roughness: 0.76, sheen: 0.19, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xff8a5a), clearcoat: 0.03, clearcoatRoughness: 0.75 }));
    const jacketDark = L(new THREE.MeshPhysicalMaterial({ map: fabA, color: 0x684947, normalMap: fabN3, normalScale: new THREE.Vector2(0.14, 0.14), roughness: 0.7, sheen: 0.3, sheenColor: new THREE.Color(0xff9070) }));
    const seamMat = L(new THREE.MeshStandardMaterial({ color: 0x382829, roughness: 0.8 }));
    const velcro = L(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.94, normalMap: fabN3, normalScale: new THREE.Vector2(0.21, 0.21) }));
    const steel = L(new THREE.MeshPhysicalMaterial({ color: 0xc4c9d1, metalness: 1, roughness: 0.26, normalMap: fabN3, normalScale: new THREE.Vector2(0.05, 0.05), clearcoat: 0.2 }));
    const steelDark = L(new THREE.MeshStandardMaterial({ color: 0x6d7178, metalness: 1, roughness: 0.4 }));
    const nylon = L(new THREE.MeshStandardMaterial({ color: 0x963c20, roughness: 0.7, normalMap: fabN3, normalScale: new THREE.Vector2(1.2, 1.2) }));
    const holeMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 });
    this.mats = { steel };

    this.arm = new THREE.Group(); scene.add(this.arm);
    this.axe = buildAxe(glN, fabN);
    this.axe.traverse(o => { if (o.isGroup) batchRigid(o); });
    // sleeve: shoulder->elbow upper arm, elbow, forearm with crease folds and seams, layered cuff with Velcro tab
    this.sleeve = new THREE.Mesh(fabricTube({ r0: 0.066, r1: 0.051, seg: 72, rings: 108, fold: 0.13, panel: true, bunch: 0.84, seed: 2, uvRep: [2, 2.2], bulge: 0.07,
      // Gather the fabric under the cuff to keep the folds inside the band.
      taper: (t) => 0.056 + 0.016 * Math.pow(1 - t, 1.4) + 0.007 * Math.sin(Math.PI * t) - 0.013 * sm(0.75, 0.87, t),
      creases: [{ t: 0.08, w: 0.07, a: 0.1, n: 4, ang: 2.0 }, { t: 0.81, w: 0.11, a: 0.09, n: 3 }], seams: [0.49, 2.65] }), jacket);
    this.cuff = new THREE.Mesh(fabricTube({ r0: 0.063, r1: 0.066, fold: 0.02, bunch: 0.5, seed: 9, rings: 24, seg: 64, uvRep: [4, 0.4] }), jacketDark);
    this.cuffIn = new THREE.Mesh(fabricTube({ r0: 0.052, r1: 0.05, fold: 0.03, bunch: 0.5, seed: 12, rings: 16, seg: 48, uvRep: [5, 0.4] }), velcro);
    this.tab = new THREE.Mesh(roundedBox(0.038, 0.048, 0.007, 0.004), velcro);
    this.tabStitch = new THREE.Mesh(roundedBox(0.03, 0.042, 0.002, 0.001, 1), seamMat);
    this.upper = new THREE.Mesh(fabricTube({ r0: 0.075, r1: 0.068, fold: 0.066, panel: true, bunch: 0.12, seed: 5, uvRep: [2, 2], creases: [{ t: 0.92, w: 0.07, a: 0.09, n: 4, ang: 2.0 }], seams: [1.0] }), jacket);
    // Continue both panels over the elbow, even when it bends past 90°.
    const elbow = new THREE.SphereGeometry(0.071, 36, 24), elbowColor = [];
    const orange = new THREE.Color(0xf47d32), red = new THREE.Color(0x9c3226);
    for (let i = 0; i < elbow.attributes.position.count; i++) {
      const z = elbow.attributes.position.getZ(i) / 0.071;
      elbowColor.push(...orange.clone().lerp(red, sm(0.44, 0.5, z)).toArray());
    }
    elbow.setAttribute('color', new THREE.Float32BufferAttribute(elbowColor, 3));
    this.elbowJ = new THREE.Mesh(elbow, jacket);
    this.arm.add(this.axe, this.sleeve, this.cuff, this.cuffIn, this.tab, this.tabStitch, this.upper, this.elbowJ);
    this.arm.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // ======================= legs + boots + crampons (world) =======================
    const pants = L(new THREE.MeshPhysicalMaterial({ color: 0x343b47, roughness: 0.72, normalMap: fabN, normalScale: new THREE.Vector2(0.24, 0.24), sheen: 0.3, sheenColor: new THREE.Color(0x6a7486) }));
    const kneeMat = L(new THREE.MeshPhysicalMaterial({ color: 0x1e2229, roughness: 0.8, normalMap: fabN3, normalScale: new THREE.Vector2(0.24, 0.24), sheen: 0.2, sheenColor: new THREE.Color(0x5a6476) }));
    const gaiter = L(new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 0.8, normalMap: fabN2, normalScale: new THREE.Vector2(0.24, 0.24) }));
    const bootMat = L(new THREE.MeshPhysicalMaterial({ color: 0x284353, roughness: 0.5, normalMap: glN2, normalScale: new THREE.Vector2(0.28, 0.28), clearcoat: 0.3, clearcoatRoughness: 0.45 }));
    const bootBlack = L(new THREE.MeshPhysicalMaterial({ color: 0x17181a, roughness: 0.55, normalMap: glN, normalScale: new THREE.Vector2(0.23, 0.23), clearcoat: 0.2 }));
    const soleMat = L(new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.95, normalMap: glN2 }));
    const laceMat = L(new THREE.MeshStandardMaterial({ color: 0x171f24, roughness: 0.8 }));
    const snow = L(new THREE.MeshStandardMaterial({ color: 0xd5e5ef, roughness: 0.91 }));
    this.legs = [];
    this.waist = new THREE.Mesh(fabricTube({
      ax: 1.1, az: 0.74, fold: 0.045, rings: 38,
      taper: t => 0.185 - 0.04 * t - 0.074 * sm(0.22, 0, t), seams: [0.55, 2.58]
    }), pants);
    this.waist.castShadow = this.waist.receiveShadow = true;
    scene.add(this.waist);
    // shared boot/crampon geometry
    const shellG = bootShellGeo(1, 0), randG = bootShellGeo(1.055, -0.105, 64, 80);
    const soleG = new THREE.ExtrudeGeometry(soleShape(), { depth: 0.02, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 4 });
    soleG.rotateX(-Math.PI / 2); soleG.translate(0, -0.012, 0);
    const lugG = roundedBox(0.016, 0.012, 0.008, 0.002, 1); lugG.rotateX(Math.PI / 2);
    const lugs = [];
    for (let z = BZ0 - 0.012; z > BZ1 + 0.01; z -= 0.019) { const w = bootW(z); const n = w > 0.04 ? 3 : 2; for (let k = 0; k < n; k++) { const x = (n === 3 ? (k - 1) * w * 0.62 : (k - 0.5) * w * 0.9); lugs.push([x, z, (k - (n - 1) / 2) * 0.5]); } }
    const bladeShape = new THREE.Shape(); bladeShape.moveTo(-0.007, 0); bladeShape.lineTo(0.007, 0); bladeShape.lineTo(0.0012, -0.036); bladeShape.lineTo(-0.0012, -0.036); bladeShape.lineTo(-0.007, 0);
    const bladeG = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.0026, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1 }); bladeG.translate(0, 0, -0.0013);
    const frontShape = new THREE.Shape(); frontShape.moveTo(0, 0.004); frontShape.lineTo(0.05, -0.004); frontShape.lineTo(0.053, -0.009); frontShape.lineTo(0.04, -0.008); frontShape.lineTo(0.036, -0.013); frontShape.lineTo(0.028, -0.009); frontShape.lineTo(0.024, -0.014); frontShape.lineTo(0.016, -0.009); frontShape.lineTo(0, -0.009); frontShape.lineTo(0, 0.004);
    const frontG = new THREE.ExtrudeGeometry(frontShape, { depth: 0.003, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1 }); frontG.translate(0, 0, -0.0015);
    const railPts = (sx) => { const pts = []; for (let z = -0.19; z <= -0.01; z += 0.02) pts.push(new THREE.Vector3(sx * (bootW(z) * 1.07 + 0.003), -0.017, z)); return new THREE.CatmullRomCurve3(pts); };
    const heelRail = (() => { const pts = []; for (let a = -1; a <= 1.001; a += 0.1) { const z = 0.03 + (BZ0 - 0.03) * Math.cos(a * Math.PI / 2) ** 0.6; pts.push(new THREE.Vector3(Math.sin(a * Math.PI / 2) * (bootW(Math.min(z, 0.06)) * 1.07 + 0.003), -0.017, z)); } return new THREE.CatmullRomCurve3(pts); })();
    const railR = () => 0.0032;
    const railG = [sweep(railPts(1), railR, { tub: 30, rad: 6, sx: 0.6, sy: 1.6 }), sweep(railPts(-1), railR, { tub: 30, rad: 6, sx: 0.6, sy: 1.6 }), sweep(heelRail, railR, { tub: 30, rad: 6, sx: 0.6, sy: 1.6 })];
    const toeBailC = new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, 0.0, -0.15), new THREE.Vector3(0.045, 0.035, -0.19), new THREE.Vector3(0.0, 0.05, -0.214), new THREE.Vector3(-0.045, 0.035, -0.19), new THREE.Vector3(-0.05, 0.0, -0.15)]);
    const heelBailC = new THREE.CatmullRomCurve3([new THREE.Vector3(0.047, -0.01, 0.07), new THREE.Vector3(0.04, 0.035, 0.11), new THREE.Vector3(0.0, 0.05, 0.126), new THREE.Vector3(-0.04, 0.035, 0.11), new THREE.Vector3(-0.047, -0.01, 0.07)]);
    const toeBailG = sweep(toeBailC, () => 0.0026, { tub: 40, rad: 8 }), heelBailG = sweep(heelBailC, () => 0.0032, { tub: 40, rad: 8 });
    for (let k = 0; k < 2; k++) {
      const thigh = new THREE.Mesh(fabricTube({ r0: 0.092, r1: 0.076, fold: 0.055, bunch: 0.12, seed: 11 + k, uvRep: [2, 2], seams: [0.0, Math.PI], creases: [{ t: 0.06, w: 0.06, a: 0.08, n: 4, ang: -Math.PI / 2 }] }), pants);
      const shin = new THREE.Mesh(fabricTube({ fold: 0.07, bunch: 0.18, seed: 21 + k, uvRep: [2, 2], seams: [-Math.PI / 2], taper: shinRadius }), gaiter);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.067, 40, 28), pants);
      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.071, 40, 28, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.18, Math.PI * 0.6), kneeMat);
      // gaiter straps + buckles (children of the shin, unit-Y space -> keep them separate and place each frame)
      const gStraps = [0.3, 0.62].map(() => { const s = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 8, 40), velcro); const b = new THREE.Mesh(roundedBox(0.02, 0.016, 0.007, 0.002), steelDark); scene.add(s, b); return { s, b }; });
      const boot = new THREE.Group();
      const shell = new THREE.Mesh(shellG, bootMat);
      const rand = new THREE.Mesh(randG, bootBlack);
      const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 40, 24, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.45), bootBlack); toeCap.scale.set(0.98, 0.72, 0.9); toeCap.position.set(0, 0.03, -0.155);
      const sole = new THREE.Mesh(soleG, soleMat);
      const lugM = new THREE.InstancedMesh(lugG, soleMat, lugs.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion();
      lugs.forEach(([x, z, a], i) => { Q.setFromAxisAngle(UP, a * 0.5); M.compose(new THREE.Vector3(x, -0.016, z), Q, new THREE.Vector3(1, 1, 1)); lugM.setMatrixAt(i, M); });
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.011, 14, 40), bootBlack); collar.rotation.x = Math.PI / 2 + 0.12; collar.scale.set(1, 1.15, 1); collar.position.set(0, 0.18, 0.04);
      const lining = new THREE.Mesh(new THREE.CylinderGeometry(0.051, 0.053, 0.07, 28), gaiter);
      lining.rotation.x = 0.12; lining.position.set(0, 0.147, 0.032);
      lining.scale.z = 1.28;
      boot.add(shell, rand, toeCap, sole, lugM, collar, lining);
      // eyelets, lacing hooks and criss-cross laces along the instep
      const eyeG = new THREE.TorusGeometry(0.0045, 0.0014, 8, 18), hookG = new THREE.TorusGeometry(0.0055, 0.0016, 8, 18, Math.PI * 1.3);
      const eyes = [];
      for (let e = 0; e < 5; e++) {
        const z = -0.105 + e * 0.025, T = bootT(z);
        for (const sx of [1, -1]) {
          const p = new THREE.Vector3(sx * 0.02, T - 0.002 + (e > 2 ? 0.003 : 0), z);
          const m = new THREE.Mesh(e > 2 ? hookG : eyeG, steelDark); m.position.copy(p); m.rotation.set(-Math.PI / 2 + 0.5, sx * 0.4, 0); boot.add(m); eyes.push(p);
        }
      }
      for (let e = 0; e < 4; e++) for (const sx of [0, 1]) { const a = eyes[e * 2 + sx], b = eyes[(e + 1) * 2 + (1 - sx)]; const lc = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 1, 6), laceMat); seg(lc, a.clone().add(new THREE.Vector3(0, 0.002, 0)), b.clone().add(new THREE.Vector3(0, 0.002, 0))); boot.add(lc); }
      // 12-point crampon: rails, linking bar, 8 vertical points, 2 secondary, 2 horizontal front points, bails, straps
      for (const g of railG) boot.add(new THREE.Mesh(g, steel));
      const link = new THREE.Mesh(roundedBox(0.014, 0.004, 0.075, 0.0015), steel); link.position.set(0, -0.019, 0.01); boot.add(link);
      for (let h = 0; h < 4; h++) { const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.006, 10), holeMat); hl.position.set(0, -0.019, -0.015 + h * 0.016); boot.add(hl); }
      const vpts = [[-0.145, 1], [-0.145, -1], [-0.085, 1], [-0.085, -1], [0.04, 1], [0.04, -1], [0.092, 1], [0.092, -1]];
      for (const [z, sx] of vpts) { const b = new THREE.Mesh(bladeG, steel); b.position.set(sx * (bootW(z) * 1.07 + 0.002), -0.017, z); b.rotation.set(0, Math.PI / 2, sx * 0.1); boot.add(b); }
      for (const sx of [1, -1]) {
        const s2 = new THREE.Mesh(bladeG, steel); s2.position.set(sx * 0.034, -0.016, -0.182); s2.rotation.set(-0.75, 0, sx * 0.08); boot.add(s2);
        const fp = new THREE.Mesh(frontG, steel); fp.position.set(sx * 0.019, -0.012, -0.2); fp.scale.z = 1.9; fp.rotation.set(0, Math.PI / 2 - sx * 0.07, 0.09); boot.add(fp);
      }
      boot.add(new THREE.Mesh(toeBailG, steel), new THREE.Mesh(heelBailG, steel));
      const lever = new THREE.Mesh(roundedBox(0.03, 0.012, 0.01, 0.003), steelDark); lever.position.set(0, 0.03, 0.124); boot.add(lever);
      const ankleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.004, 8, 56), nylon); ankleStrap.rotation.x = Math.PI / 2 + 0.25; ankleStrap.scale.set(1, 1.22, 2.1); ankleStrap.position.set(0, 0.135, 0.025); boot.add(ankleStrap);
      const toeStrap = new THREE.Mesh(sweep(new THREE.CatmullRomCurve3([new THREE.Vector3(0.0, 0.05, -0.205), new THREE.Vector3(0.0, 0.08, -0.12), new THREE.Vector3(0.0, 0.118, -0.04), new THREE.Vector3(0.03, 0.135, 0.0)]), () => 0.007, { tub: 30, rad: 6, sx: 0.65, sy: 1 }), velcro); boot.add(toeStrap);
      const patch = new THREE.Mesh(roundedBox(0.028, 0.022, 0.003, 0.0015, 1), nylon);
      patch.rotation.x = -1.42; patch.position.set(k ? 0.016 : -0.016, 0.078, -0.136); boot.add(patch);
      // Granular crust collects in small patches along the metal toe bail.
      const ice = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1), snow, 96);
      for (let i = 0; i < ice.count; i++) {
        const u = (i * 0.13 + 0.23) % 1;
        const f = noise2(i * 1.9, k + 0.23);
        const p = toeBailC.getPointAt(u);
        p.y += 0.004 * f;
        p.z += 0.0025 * noise2(i * 0.32, k);
        const r = 0.0007 + 0.003 * Math.abs(f) * sm(-0.42, 0.3, noise2(u * 8, k + 1));
        Q.setFromAxisAngle(UP, f * Math.PI);
        ice.setMatrixAt(i, M.compose(p, Q, new THREE.Vector3(r, r * 0.9, r * 1.28)));
      }
      boot.add(ice);
      const buckle = new THREE.Mesh(roundedBox(0.022, 0.018, 0.006, 0.002), steelDark); buckle.position.set(0.058, 0.135, 0.01); buckle.rotation.y = Math.PI / 2; boot.add(buckle);
      batchRigid(boot);
      boot.scale.setScalar(1.12);
      boot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      for (const o of [thigh, shin, knee, kneePad]) { o.castShadow = true; o.receiveShadow = true; }
      gStraps.forEach(({ s, b }) => { s.castShadow = b.castShadow = true; s.receiveShadow = b.receiveShadow = true; });
      scene.add(thigh, shin, boot, knee, kneePad);
      this.legs.push({ thigh, shin, boot, knee, kneePad, gStraps });
    }

    // ======================= shadow-only climber proxy =======================
    // Never drawn in the main pass (no colour, no depth) but rendered into the sun's shadow map.
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.ghost = new THREE.Group();
    const add = (g, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0) => { const m = new THREE.Mesh(g, ghost); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.x = rx; m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; this.ghost.add(m); return m; };
    // coordinates: origin at the eye, +x right, -z forward, y up
    add(new THREE.SphereGeometry(0.135, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.6), 0, 0.07, 0.03, 1, 0.95, 1.12); // helmet
    add(new THREE.SphereGeometry(0.1, 24, 16), 0, -0.02, 0.04, 0.9, 1.15, 1.0);                                    // head
    add(new THREE.CylinderGeometry(0.055, 0.065, 0.14, 16), 0, -0.16, 0.06);                                        // neck
    add(new THREE.CapsuleGeometry(0.17, 0.42, 8, 24), 0, -0.5, 0.1, 1.15, 1, 0.68);                                  // torso
    add(new THREE.CapsuleGeometry(0.075, 0.38, 6, 16), 0, -0.25, 0.1, 3.4, 0.25, 1.0, 0);                             // shoulders
    add(roundedBox(0.34, 0.56, 0.22, 0.05), 0, -0.42, 0.3);                                               // backpack
    add(roundedBox(0.2, 0.12, 0.16, 0.04), 0, -0.07, 0.3);                                                          // pack lid
    add(new THREE.CapsuleGeometry(0.058, 0.26, 6, 16), -0.26, -0.43, 0.08, 1, 1, 1, -0.15);          // left arm
    add(new THREE.CapsuleGeometry(0.05, 0.24, 6, 16), -0.29, -0.72, 0.0, 1, 1, 1, -0.6);
    add(new THREE.SphereGeometry(0.055, 16, 12), -0.29, -0.86, -0.1);
    add(new THREE.CapsuleGeometry(0.15, 0.12, 6, 16), 0, -0.88, 0.1, 1.2, 1, 0.8);                                   // hips
    batchRigid(this.ghost);
    this.ghost.traverse(o => { if (o.isMesh) o.castShadow = true; });
    scene.add(this.ghost);
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }

  triangles() {
    let n = 0;
    const count = (o) => { if (!o.isMesh || o.material.colorWrite === false) return; const g = o.geometry; const t = (g.index ? g.index.count : g.attributes.position.count) / 3; n += t * (o.isInstancedMesh ? o.count : 1); };
    this.arm.traverse(count); count(this.waist); for (const L of this.legs) { [L.thigh, L.shin, L.knee, L.kneePad].forEach(count); L.boot.traverse(count); L.gStraps.forEach(({ s, b }) => { count(s); count(b); }); }
    return Math.round(n);
  }

  // The axe moves with the stride until the spike bites. Once planted, the
  // world anchor fixes the spike while the shoulder can still settle and turn.
  updateArm(plant, phase, t, sway, swing, lookPitch = 0, anchor = null) {
    const [hand, down, wrist, elbow, v] = this._v;
    const turn = torsoTurn(this.camera.rotation.y - this.arm.rotation.y);
    this.arm.rotation.y += turn;
    const step = Math.cos(phase * Math.PI * 2);
    const relax = sm(-1.05, -1.45, lookPitch);
    const lift = swing * (1 - swing) * 0.42;
    hand.set(
      0.415 + step * 0.019 + sway * 0.023 + relax * 0.11,
      -0.427 + Math.sin(t * 2) * 0.005 + step * 0.022 - relax * 0.245,
      -0.4 + step * 0.072 + relax * 0.728
    );
    const bite = sm(0, 0.93, plant);
    this.axe.rotation.set(0.178 + 0.04 * step * (1 - bite), -0.32 - 0.05 * (1 - bite),
      -0.113 - 0.14 * (1 - bite) + lift, 'YXZ');
    down.set(0, -AXE_LENGTH, 0).applyQuaternion(this.axe.quaternion);
    if (anchor && bite > 0) {
      v.copy(anchor); v.y -= 0.064;
      this.arm.worldToLocal(v);
      hand.lerp(v.sub(down), bite);
    }
    hand.y += lift;
    this.axe.position.copy(hand);

    wrist.copy(WRIST).applyQuaternion(this.axe.quaternion).add(hand);
    elbow.set(0.49 + sway * 0.03 + bite * 0.085, -0.49 + bite * 0.17,
      -0.10 - bite * 0.045 + (step * 0.06 + relax * 0.41) * (1 - bite));
    const reachingAcross = bite * sm(0.12, -0.37, wrist.x);
    const shoulderX = 0.265 - 0.48 * reachingAcross;
    const shoulderZ = 0.175 + 0.095 * reachingAcross;
    if (bite && turn) {
      // Reach to the contact from the turned shoulder rather than stretching
      // the forearm as the climber looks away from the spike.
      v.set(shoulderX, -0.289, shoulderZ).lerp(wrist, 0.5);
      v.x += 0.055 - reachingAcross * 0.164; v.y -= 0.074;
      elbow.lerp(v, bite * sm(0, 1.2, Math.abs(turn)));
    }
    seg(this.sleeve, elbow, v.copy(wrist).lerp(elbow, -0.018));
    seg(this.upper, v.set(shoulderX, -0.289, shoulderZ), elbow); this.elbowJ.position.copy(elbow);
    this.elbowJ.quaternion.copy(this.sleeve.quaternion);
    v.subVectors(elbow, wrist).normalize();
    seg(this.cuff, hand.copy(wrist).addScaledVector(v, -0.002), down.copy(wrist).addScaledVector(v, 0.046));
    seg(this.cuffIn, hand.copy(wrist).addScaledVector(v, -0.016), down.copy(wrist).addScaledVector(v, 0.017));
    this.tab.quaternion.copy(this.cuff.quaternion); this.tab.rotateY(0.73);
    this.tab.position.copy(this.cuff.position).add(v.set(-0.044, 0, -0.049).applyQuaternion(this.cuff.quaternion));
    this.tabStitch.quaternion.copy(this.tab.quaternion);
    this.tabStitch.position.copy(this.cuff.position).add(v.set(-0.047, 0, -0.052).applyQuaternion(this.cuff.quaternion));
  }

  // The pelvis follows a large turn, but each knee bends along the route
  // so the boots remain fixed in the snow.
  updateLegs(eye, yaw, feet, crouch, lookYaw = 0, lean = 0) {
    const torsoYaw = yaw + torsoTurn(lookYaw);
    const c = Math.cos(torsoYaw), s = Math.sin(torsoYaw);
    const torsoForward = new THREE.Vector3(-s, 0, -c);
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    // The head can turn independently of the shoulders and axe.
    this.ghost.position.copy(eye);
    this.ghost.rotation.set(0, torsoYaw, -lean * 0.07, 'YXZ');
    this.waist.position.copy(eye).addScaledVector(UP, -0.64 + crouch * 0.1).addScaledVector(torsoForward, -0.305);
    this.waist.rotation.set(0.41, torsoYaw, 0, 'YXZ');
    this.waist.scale.y = 0.395;
    for (let k = 0; k < 2; k++) {
      const L = this.legs[k], f = feet[k];
      const hip = new THREE.Vector3().copy(eye).addScaledVector(UP, -0.72 + crouch * 0.1).addScaledVector(right, k ? 0.103 : -0.103).addScaledVector(torsoForward, -0.283);
      L.boot.position.set(f.x, f.y + 0.034, f.z);
      L.boot.rotation.set(f.pitch || 0, yaw + (k ? -0.06 : 0.06), f.roll || 0, 'YXZ');
      const ankle = new THREE.Vector3(0, 0.175, 0.04).multiplyScalar(1.12).applyQuaternion(L.boot.quaternion).add(L.boot.position);
      const d = new THREE.Vector3().subVectors(ankle, hip); const D = d.length();
      const along = D * 0.5, h = 0.04 + Math.max(0, 0.84 - D) * 0.6;
      const dir = d.clone().normalize();
      const bend = fwd.clone().sub(dir.clone().multiplyScalar(fwd.dot(dir))).normalize();
      const knee = hip.clone().addScaledVector(dir, along).addScaledVector(bend, h);
      seg(L.thigh, hip, knee); seg(L.shin, knee, ankle); L.knee.position.copy(knee);
      // knee panel faces the bend direction
      L.kneePad.position.copy(knee); L.kneePad.lookAt(knee.clone().add(bend));
      // gaiter straps around the calf
      L.gStraps.forEach(({ s: st, b }, j) => {
        const tt = j === 0 ? 0.42 : 0.74, r = shinRadius(tt);
        st.position.lerpVectors(knee, ankle, tt);
        st.quaternion.copy(L.shin.quaternion); st.rotateX(Math.PI / 2);
        st.scale.set(r * 1.12, r * 0.9, r);
        b.position.set((k ? 1 : -1) * r * 1.12, 0, 0).applyQuaternion(st.quaternion).add(st.position);
        b.quaternion.copy(st.quaternion);
      });
    }
  }
}
