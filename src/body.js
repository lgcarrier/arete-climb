// First-person body, v3 high-detail pass.
// Camera space: sculpted Gore-Tex sleeve (shoulder->forearm taper, elbow crease folds, seams, layered Velcro cuff),
// articulated glove (palm, thumb, 4 curved 3-knuckle fingers wrapped round the axe, leather palm/knuckle patches,
// gauntlet with strap) and a technical ice axe (forged serrated pick, adze, carabiner hole, bevelled collar, anodised
// curved shaft, ribbed rubber grip, nylon leash, steel spike).
// World space: IK legs in shell trousers with knee panels and folds, buckled gaiters, multi-part lofted mountaineering
// boots (molded shell, rand/welt, toe cap, eyelets, hooks, laces, lugged sole) and 12-point steel crampons.
// Plus an invisible full-body shadow proxy (helmet, head, torso, pack, left arm) so the climber's own silhouette
// is cast onto the snow.
import * as THREE from 'three';
import { noise2 } from './noise.js';
import { selfLit } from './shaders.js';

const UP = new THREE.Vector3(0, 1, 0);
const sq = (v) => v * v;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function seg(mesh, a, b) { // orient a unit Y-shape between a and b
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  mesh.scale.set(1, len, 1);
}

// Organic fabric tube, unit length on Y (-0.5..0.5). r0 bottom, r1 top. Folds bunch near 'bunch'; 'creases' adds
// sharp compression rings (elbow / knee); 'seams' carves stitched grooves at given angles.
function fabricTube({ r0, r1, ax = 1.12, az = 0.9, seg: S = 64, rings = 110, fold = 0.05, bunch = 0.85, seed = 1, uvRep = [2, 1.5], bulge = 0, creases = [], seams = [], taper = null }) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= S; i++) {
      const u = i / S, th = u * Math.PI * 2;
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
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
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
const tipR = (r0, bulges = []) => (t) => { let r = r0 * (1 - 0.18 * t); for (const b of bulges) r *= 1 + 0.1 * Math.exp(-((t - b) * (t - b)) / 0.002); const tip = t > 0.9 ? Math.sqrt(Math.max(0, 1 - ((t - 0.9) / 0.1) ** 2)) : 1; const base = t < 0.04 ? 0.7 + 0.3 * (t / 0.04) : 1; return Math.max(1e-4, r * tip * base); };

function roundedBox(w, h, d, r, segs = 3) {
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * r * 0.6), bevelEnabled: true, bevelSize: r * 0.6, bevelThickness: r * 0.6, bevelSegments: segs, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * r * 0.6) / 2); g.computeVertexNormals();
  return g;
}

function tex(url, srgb, rep) {
  const t = new THREE.TextureLoader().load(url);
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
    const v = j / R, z = BZ0 + (BZ1 - BZ0) * v, W = bootW(z) * scale, T = bootT(z) * (scale > 1 ? 1 : 1) + rise;
    const yb = 0.012, mid = (T + yb) / 2, half = (T - yb) / 2;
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
  for (let j = 0; j < R; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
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
    const fabA = tex('./assets/fabric_albedo.jpg', true, 1), fabN = tex('./assets/fabric_normal.jpg', false, 1);
    const fabN2 = tex('./assets/fabric_normal.jpg', false, 3), fabN3 = tex('./assets/fabric_normal.jpg', false, 6);
    const glA = tex('./assets/glove_albedo.jpg', true, 1.5), glN = tex('./assets/glove_normal.jpg', false, 1.5);
    const glN2 = tex('./assets/glove_normal.jpg', false, 4), glN3 = tex('./assets/glove_normal.jpg', false, 9);
    const L = (m) => selfLit(m);
    const jacket = L(new THREE.MeshPhysicalMaterial({ map: fabA, normalMap: fabN, normalScale: new THREE.Vector2(1.15, 1.15), color: 0xffffff, roughness: 0.58, roughnessMap: null, sheen: 0.4, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xff8a5a), clearcoat: 0.12, clearcoatRoughness: 0.6 }));
    const jacketDark = L(new THREE.MeshPhysicalMaterial({ map: fabA, color: 0x8a6a62, normalMap: fabN3, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.7, sheen: 0.3, sheenColor: new THREE.Color(0xff9070) }));
    const seamMat = L(new THREE.MeshStandardMaterial({ color: 0x5a1c10, roughness: 0.8 }));
    const velcro = L(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.94, normalMap: fabN3, normalScale: new THREE.Vector2(1.8, 1.8) }));
    const glove = L(new THREE.MeshStandardMaterial({ map: glA, normalMap: glN, normalScale: new THREE.Vector2(1.25, 1.25), color: 0xaaaaaa, roughness: 0.64 }));
    const leather = L(new THREE.MeshPhysicalMaterial({ color: 0x3a2a1e, roughness: 0.48, normalMap: glN3, normalScale: new THREE.Vector2(1.6, 1.6), clearcoat: 0.25, clearcoatRoughness: 0.5 }));
    const gloveCuff = L(new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.85, normalMap: fabN2, normalScale: new THREE.Vector2(1.3, 1.3) }));
    const shaftMat = L(new THREE.MeshPhysicalMaterial({ color: 0x2f8f3c, metalness: 0.8, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2, normalMap: glN3, normalScale: new THREE.Vector2(0.05, 0.05) }));
    const steel = L(new THREE.MeshPhysicalMaterial({ color: 0xc4c9d1, metalness: 1, roughness: 0.26, normalMap: fabN3, normalScale: new THREE.Vector2(0.05, 0.05), clearcoat: 0.2 }));
    const steelDark = L(new THREE.MeshStandardMaterial({ color: 0x6d7178, metalness: 1, roughness: 0.4 }));
    const rubber = L(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9, normalMap: glN2, normalScale: new THREE.Vector2(1.5, 1.5) }));
    const rubberGrip = L(new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.85, normalMap: glN3, normalScale: new THREE.Vector2(1.2, 1.2) }));
    const nylon = L(new THREE.MeshStandardMaterial({ color: 0x1f3f9a, roughness: 0.7, normalMap: fabN3, normalScale: new THREE.Vector2(1.2, 1.2) }));
    const holeMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 });
    this.mats = { steel };

    // ======================= arm + axe (camera space) =======================
    this.arm = new THREE.Group(); scene.add(this.arm);
    const axe = this.axe = new THREE.Group();
    // shaft: elliptical, gently curved, anodised
    const shaftG = new THREE.CylinderGeometry(0.0145, 0.0134, 0.6, 40, 48, false);
    { const p = shaftG.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = (y + 0.3) / 0.6; p.setX(i, p.getX(i) * 1.22 - 0.012 * Math.sin(Math.PI * t)); p.setZ(i, p.getZ(i) * 0.92); } shaftG.computeVertexNormals(); }
    const shaft = new THREE.Mesh(shaftG, shaftMat); shaft.position.y = -0.3;
    // lower ribbed rubber grip with finger-rest flare
    const gp = []; for (let i = 0; i <= 64; i++) { const t = i / 64, y = -0.09 + t * 0.18; const r = 0.0175 + 0.0012 * (Math.sin(t * Math.PI * 22) > 0 ? 1 : 0) * sm(0.05, 0.12, t) * (1 - sm(0.85, 0.95, t)) + 0.004 * Math.exp(-sq((t - 0.04) / 0.04)); gp.push(new THREE.Vector2(r, y)); }
    const grip = new THREE.Mesh(new THREE.LatheGeometry(gp, 40), rubberGrip); grip.scale.set(1.22, 1, 0.92); grip.position.set(-0.004, -0.47, 0);
    // spike: ferrule + forged tip with carabiner hole
    const sp = [new THREE.Vector2(0.0001, -0.075), new THREE.Vector2(0.004, -0.066), new THREE.Vector2(0.0105, -0.035), new THREE.Vector2(0.0135, -0.012), new THREE.Vector2(0.0152, 0.0), new THREE.Vector2(0.0148, 0.018), new THREE.Vector2(0.0001, 0.02)];
    const spike = new THREE.Mesh(new THREE.LatheGeometry(sp, 28), steel); spike.scale.set(1.15, 1, 0.8); spike.position.y = -0.6;
    const spHole = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.03, 16), holeMat); spHole.rotation.z = Math.PI / 2; spHole.position.y = -0.628;
    // head plate: curved pick with 12 serrations + carabiner hole, adze, collar
    const pickShape = new THREE.Shape();
    pickShape.moveTo(-0.016, 0.026); pickShape.lineTo(0.0, 0.026); pickShape.quadraticCurveTo(0.13, 0.024, 0.262, -0.052); pickShape.lineTo(0.252, -0.067);
    const teeth = 12;
    for (let i = 0; i <= teeth; i++) { const u = i / teeth, x = 0.245 - u * 0.15, yb = -0.061 + u * 0.03; pickShape.lineTo(x, yb); pickShape.lineTo(x - 0.0055, yb + 0.0068); }
    pickShape.quadraticCurveTo(0.05, -0.016, 0.0, -0.03); pickShape.lineTo(-0.016, -0.03); pickShape.lineTo(-0.016, 0.026);
    const hole = new THREE.Path(); hole.absellipse(0.034, 0.0, 0.0085, 0.0065, 0, Math.PI * 2, true); pickShape.holes.push(hole);
    const pickGeo = new THREE.ExtrudeGeometry(pickShape, { depth: 0.0075, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0022, bevelSegments: 3, curveSegments: 24 });
    pickGeo.translate(0, 0, -0.00375);
    const pick = new THREE.Mesh(pickGeo, steel); pick.rotation.y = Math.PI / 2;
    const adzeShape = new THREE.Shape();
    adzeShape.moveTo(-0.01, 0.02); adzeShape.quadraticCurveTo(0.06, 0.014, 0.108, -0.004); adzeShape.lineTo(0.116, -0.02); adzeShape.quadraticCurveTo(0.05, -0.014, -0.01, -0.024);
    const adzeGeo = new THREE.ExtrudeGeometry(adzeShape, { depth: 0.04, bevelEnabled: true, bevelSize: 0.0022, bevelThickness: 0.0022, bevelSegments: 3, curveSegments: 18, steps: 6 });
    adzeGeo.translate(0, 0, -0.02);
    { const p = adzeGeo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, p.getY(i) - 120 * z * z * x); } adzeGeo.computeVertexNormals(); } // scooped
    const adze = new THREE.Mesh(adzeGeo, steel); adze.rotation.y = -Math.PI / 2;
    const cp = [new THREE.Vector2(0.0001, 0.03), new THREE.Vector2(0.012, 0.03), new THREE.Vector2(0.0175, 0.022), new THREE.Vector2(0.0185, -0.02), new THREE.Vector2(0.0165, -0.05), new THREE.Vector2(0.0152, -0.062), new THREE.Vector2(0.0001, -0.062)];
    const collar = new THREE.Mesh(new THREE.LatheGeometry(cp, 36), steelDark); collar.scale.set(0.95, 1, 1.2);
    const rivetG = new THREE.CylinderGeometry(0.0042, 0.0042, 0.044, 16);
    const r1 = new THREE.Mesh(rivetG, steel); r1.rotation.x = Math.PI / 2; r1.position.y = -0.012;
    const r2 = new THREE.Mesh(rivetG, steel); r2.rotation.x = Math.PI / 2; r2.position.y = -0.045;
    const head = new THREE.Group(); head.add(pick, adze, collar, r1, r2); head.position.y = 0.005;
    // nylon leash: loop from the head down to a wrist strap
    const leashC = new THREE.CatmullRomCurve3([new THREE.Vector3(0.0, -0.06, 0.02), new THREE.Vector3(0.03, -0.13, 0.05), new THREE.Vector3(0.05, -0.2, 0.06), new THREE.Vector3(0.04, -0.24, 0.035)]);
    const leash = new THREE.Mesh(sweep(leashC, () => 0.0055, { tub: 40, rad: 8, sx: 1, sy: 0.35 }), nylon);
    axe.add(shaft, grip, spike, spHole, head, leash);

    // glove: palm on +X, fingers wrap the shaft through -Z to -X, thumb over +Z
    const hand = new THREE.Group();
    const palmG = new THREE.SphereGeometry(0.05, 48, 36);
    const palm = new THREE.Mesh(palmG, glove); palm.scale.set(0.84, 1.34, 0.98); palm.position.set(0.027, -0.078, 0.008);
    const palmPatch = new THREE.Mesh(new THREE.SphereGeometry(0.0505, 40, 30, -Math.PI * 0.45, Math.PI * 0.9, Math.PI * 0.25, Math.PI * 0.5), leather);
    palmPatch.scale.copy(palm.scale); palmPatch.position.copy(palm.position);
    const backPad = new THREE.Mesh(roundedBox(0.03, 0.09, 0.012, 0.005), gloveCuff); backPad.position.set(0.067, -0.08, 0.004); backPad.rotation.y = Math.PI / 2;
    hand.add(palm, palmPatch, backPad);
    for (let i = 0; i < 4; i++) {
      const y = -0.036 - i * 0.0232, fr = i === 3 ? 0.0088 : 0.0102 - i * 0.0003;
      const a0 = 0.25 - i * 0.03, a1 = -2.35 + i * 0.12;
      const pts = [];
      for (let k = 0; k <= 10; k++) { const t = k / 10, a = a0 + (a1 - a0) * t, R = 0.036 - 0.011 * sm(0, 0.6, t) + 0.002 * Math.sin(t * Math.PI); pts.push(new THREE.Vector3(Math.cos(a) * R, y - t * 0.004, Math.sin(a) * R)); }
      const fc = new THREE.CatmullRomCurve3(pts);
      hand.add(new THREE.Mesh(sweep(fc, tipR(fr, [0.36, 0.68]), { tub: 56, rad: 18, sx: 1, sy: 0.9 }), glove));
      // leather knuckle reinforcement over the first joint
      const kn = new THREE.Mesh(new THREE.SphereGeometry(fr * 1.25, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), leather);
      const ka = a0 + (a1 - a0) * 0.36, kR = 0.036 - 0.011 * sm(0, 0.6, 0.36) + fr * 0.55;
      kn.position.set(Math.cos(ka) * kR, y, Math.sin(ka) * kR); kn.quaternion.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(ka), 0, Math.sin(ka))); kn.scale.set(1, 0.55, 1.1);
      hand.add(kn);
    }
    { // thumb: thenar pad + curved two-joint thumb over the index finger
      const th = new THREE.Mesh(new THREE.SphereGeometry(0.022, 28, 20), glove); th.position.set(0.03, -0.045, 0.03); th.scale.set(1, 1.3, 0.9); hand.add(th);
      const pts = []; for (let k = 0; k <= 8; k++) { const t = k / 8, a = 0.55 + t * 1.9, R = 0.036 - 0.01 * t; pts.push(new THREE.Vector3(Math.cos(a) * R, -0.05 + t * 0.018, Math.sin(a) * R)); }
      hand.add(new THREE.Mesh(sweep(new THREE.CatmullRomCurve3(pts), tipR(0.0118, [0.5]), { tub: 44, rad: 18 }), glove));
    }
    const gaunt = new THREE.Mesh(fabricTube({ r0: 0.049, r1: 0.043, ax: 1.05, az: 0.95, fold: 0.045, bunch: 0.3, seed: 4, uvRep: [3, 2], seg: 48, rings: 60, seams: [1.2] }), gloveCuff);
    seg(gaunt, new THREE.Vector3(0.032, -0.19, 0.046), new THREE.Vector3(0.026, -0.095, 0.02));
    const gStrap = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.0045, 8, 48), nylon); gStrap.scale.set(1.08, 0.96, 1.25);
    gStrap.position.set(0.031, -0.168, 0.04); gStrap.quaternion.copy(gaunt.quaternion); gStrap.rotateX(Math.PI / 2);
    const gBuckle = new THREE.Mesh(roundedBox(0.018, 0.012, 0.006, 0.002), steelDark); gBuckle.position.set(0.084, -0.168, 0.035); gBuckle.rotation.y = Math.PI / 2;
    hand.add(gaunt, gStrap, gBuckle);
    axe.add(hand);

    // sleeve: shoulder->elbow upper arm, elbow, forearm with crease folds and seams, layered cuff with Velcro tab
    this.sleeve = new THREE.Mesh(fabricTube({ r0: 0.066, r1: 0.051, fold: 0.055, bunch: 0.84, seed: 2, uvRep: [2, 2.2], bulge: 0.07,
      taper: (t) => 0.054 + 0.014 * Math.pow(1 - t, 1.4) + 0.004 * Math.sin(Math.PI * t), creases: [{ t: 0.08, w: 0.07, a: 0.1, n: 4, ang: 2.0 }, { t: 0.9, w: 0.08, a: 0.07, n: 6 }], seams: [0.4, 3.6] }), jacket);
    this.cuff = new THREE.Mesh(fabricTube({ r0: 0.059, r1: 0.057, fold: 0.02, bunch: 0.5, seed: 9, rings: 24, seg: 64, uvRep: [4, 0.4] }), jacketDark);
    this.cuffIn = new THREE.Mesh(fabricTube({ r0: 0.052, r1: 0.05, fold: 0.03, bunch: 0.5, seed: 12, rings: 16, seg: 48, uvRep: [5, 0.4] }), velcro);
    this.tab = new THREE.Mesh(roundedBox(0.034, 0.056, 0.009, 0.004), velcro);
    this.tabStitch = new THREE.Mesh(roundedBox(0.026, 0.048, 0.002, 0.001, 1), seamMat);
    axe.scale.setScalar(0.88);
    this.upper = new THREE.Mesh(fabricTube({ r0: 0.075, r1: 0.068, fold: 0.05, bunch: 0.12, seed: 5, uvRep: [2, 2], creases: [{ t: 0.92, w: 0.07, a: 0.09, n: 4, ang: 2.0 }], seams: [1.0] }), jacket);
    this.elbowJ = new THREE.Mesh(new THREE.SphereGeometry(0.067, 48, 32), jacket);
    this.arm.add(axe, this.sleeve, this.cuff, this.cuffIn, this.tab, this.tabStitch, this.upper, this.elbowJ);
    this.arm.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });

    // ======================= legs + boots + crampons (world) =======================
    const pants = L(new THREE.MeshPhysicalMaterial({ color: 0x343b47, roughness: 0.72, normalMap: fabN, normalScale: new THREE.Vector2(1.25, 1.25), sheen: 0.3, sheenColor: new THREE.Color(0x6a7486) }));
    const kneeMat = L(new THREE.MeshPhysicalMaterial({ color: 0x1e2229, roughness: 0.8, normalMap: fabN3, normalScale: new THREE.Vector2(1.6, 1.6), sheen: 0.2, sheenColor: new THREE.Color(0x5a6476) }));
    const gaiter = L(new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 0.8, normalMap: fabN2, normalScale: new THREE.Vector2(1.35, 1.35) }));
    const bootMat = L(new THREE.MeshPhysicalMaterial({ map: fabA, color: 0xffb860, roughness: 0.5, normalMap: glN2, normalScale: new THREE.Vector2(0.7, 0.7), clearcoat: 0.3, clearcoatRoughness: 0.45 }));
    const bootBlack = L(new THREE.MeshPhysicalMaterial({ color: 0x17181a, roughness: 0.55, normalMap: glN, normalScale: new THREE.Vector2(0.9, 0.9), clearcoat: 0.2 }));
    const soleMat = L(new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.95, normalMap: glN2 }));
    const laceMat = L(new THREE.MeshStandardMaterial({ color: 0xb8402a, roughness: 0.8 }));
    this.legs = [];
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
      const thigh = new THREE.Mesh(fabricTube({ r0: 0.069, r1: 0.077, fold: 0.055, bunch: 0.12, seed: 11 + k, uvRep: [2, 2], seams: [0.0, Math.PI], creases: [{ t: 0.06, w: 0.06, a: 0.08, n: 4, ang: -Math.PI / 2 }] }), pants);
      const shin = new THREE.Mesh(fabricTube({ r0: 0.074, r1: 0.056, fold: 0.07, bunch: 0.18, seed: 21 + k, uvRep: [2, 2], seams: [-Math.PI / 2], taper: (t) => 0.056 + 0.02 * Math.pow(1 - t, 3) + 0.006 * Math.exp(-sq((t - 0.55) / 0.15)) }), gaiter);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.067, 40, 28), pants);
      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.071, 40, 28, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.18, Math.PI * 0.6), kneeMat);
      // gaiter straps + buckles (children of the shin, unit-Y space -> keep them separate and place each frame)
      const gStraps = [0.3, 0.62].map(() => { const s = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 8, 56), nylon); const b = new THREE.Mesh(roundedBox(0.02, 0.016, 0.007, 0.002), steelDark); scene.add(s, b); return { s, b }; });
      const boot = new THREE.Group();
      const shell = new THREE.Mesh(shellG, bootMat);
      const rand = new THREE.Mesh(randG, bootBlack);
      const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 40, 24, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.45), bootBlack); toeCap.scale.set(0.98, 0.72, 0.9); toeCap.position.set(0, 0.03, -0.155);
      const sole = new THREE.Mesh(soleG, soleMat);
      const lugM = new THREE.InstancedMesh(lugG, soleMat, lugs.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion();
      lugs.forEach(([x, z, a], i) => { Q.setFromAxisAngle(UP, a * 0.5); M.compose(new THREE.Vector3(x, -0.016, z), Q, new THREE.Vector3(1, 1, 1)); lugM.setMatrixAt(i, M); });
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.013, 14, 48), bootBlack); collar.rotation.x = Math.PI / 2 + 0.12; collar.scale.set(1, 1.15, 1); collar.position.set(0, 0.18, 0.04);
      boot.add(shell, rand, toeCap, sole, lugM, collar);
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
        const fp = new THREE.Mesh(frontG, steel); fp.position.set(sx * 0.019, -0.012, -0.2); fp.rotation.set(0, Math.PI / 2, -0.2); boot.add(fp);
      }
      boot.add(new THREE.Mesh(toeBailG, steel), new THREE.Mesh(heelBailG, steel));
      const lever = new THREE.Mesh(roundedBox(0.03, 0.012, 0.01, 0.003), steelDark); lever.position.set(0, 0.03, 0.124); boot.add(lever);
      const ankleStrap = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.0048, 8, 56), nylon); ankleStrap.rotation.x = Math.PI / 2 + 0.25; ankleStrap.scale.set(1, 1.2, 2.2); ankleStrap.position.set(0, 0.135, 0.025); boot.add(ankleStrap);
      const toeStrap = new THREE.Mesh(sweep(new THREE.CatmullRomCurve3([new THREE.Vector3(0.0, 0.05, -0.205), new THREE.Vector3(0.0, 0.08, -0.12), new THREE.Vector3(0.0, 0.118, -0.04), new THREE.Vector3(0.03, 0.135, 0.0)]), () => 0.007, { tub: 30, rad: 6, sx: 0.3, sy: 1 }), nylon); boot.add(toeStrap);
      const buckle = new THREE.Mesh(roundedBox(0.022, 0.018, 0.006, 0.002), steelDark); buckle.position.set(0.072, 0.135, 0.01); buckle.rotation.y = Math.PI / 2; boot.add(buckle);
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
    this.pack = add(roundedBox(0.34, 0.56, 0.22, 0.05), 0, -0.42, 0.3);                                               // backpack
    add(roundedBox(0.2, 0.12, 0.16, 0.04), 0, -0.07, 0.3);                                                          // pack lid
    this.lUpper = add(new THREE.CapsuleGeometry(0.058, 0.26, 6, 16), -0.26, -0.43, 0.08, 1, 1, 1, -0.15);          // left arm
    this.lFore = add(new THREE.CapsuleGeometry(0.05, 0.24, 6, 16), -0.29, -0.72, 0.0, 1, 1, 1, -0.6);
    this.lHand = add(new THREE.SphereGeometry(0.055, 16, 12), -0.29, -0.86, -0.1);
    add(new THREE.CapsuleGeometry(0.15, 0.12, 6, 16), 0, -0.88, 0.1, 1.2, 1, 0.8);                                   // hips
    scene.add(this.ghost);
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]; this._m = new THREE.Matrix4();
  }

  triangles() {
    let n = 0; const seen = new Set();
    const count = (o) => { if (!o.isMesh || o.material.colorWrite === false) return; const g = o.geometry; const t = (g.index ? g.index.count : g.attributes.position.count) / 3; n += t * (o.isInstancedMesh ? o.count : 1); };
    this.arm.traverse(count); for (const L of this.legs) { [L.thigh, L.shin, L.knee, L.kneePad].forEach(count); L.boot.traverse(count); L.gStraps.forEach(({ s, b }) => { count(s); count(b); }); }
    return Math.round(n);
  }

  // arm pose: plant in [0,1], phase = walk phase, t = time
  updateArm(plant, phase, t, sway, swing) {
    const bobY = Math.sin(phase * Math.PI * 2) * 0.012, bobX = Math.cos(phase * Math.PI * 2) * 0.008;
    const p = plant;
    const hand = new THREE.Vector3(
      THREE.MathUtils.lerp(0.27, 0.16, p) + bobX + sway * 0.02,
      THREE.MathUtils.lerp(-0.17, -0.36, p) + bobY,
      THREE.MathUtils.lerp(-0.56, -0.72, p));
    hand.y += swing * (1 - swing) * 0.5;
    this.axe.position.copy(hand);
    const dir = this._v[0].set(THREE.MathUtils.lerp(-0.42, -0.08, p), THREE.MathUtils.lerp(-0.8, -0.96, p), THREE.MathUtils.lerp(-0.2, -0.16, p)).normalize();
    const yA = this._v[1].copy(dir).negate();
    const pick = this._v[2].set(-1, 0.25 + bobX, -0.55).normalize();
    const zA = this._v[3].copy(pick).addScaledVector(yA, -pick.dot(yA)).normalize().negate();
    const xA = this._v[4].crossVectors(yA, zA);
    this._m.makeBasis(xA, yA, zA); this.axe.quaternion.setFromRotationMatrix(this._m);
    const wrist = this._v[0].set(0.03, -0.18, 0.046).multiplyScalar(0.88).applyQuaternion(this.axe.quaternion).add(hand);
    const elbow = this._v[1].set(0.4, -0.42 + p * 0.03, -0.2);
    seg(this.sleeve, elbow, this._v[2].copy(wrist).lerp(elbow, -0.04));
    seg(this.upper, this._v[2].set(0.38, -0.3, 0.22), elbow); this.elbowJ.position.copy(elbow);
    seg(this.cuff, this._v[3].copy(wrist).lerp(elbow, 0.0), this._v[4].copy(wrist).lerp(elbow, 0.12));
    seg(this.cuffIn, this._v[3].copy(wrist).lerp(elbow, -0.05), this._v[4].copy(wrist).lerp(elbow, 0.03));
    // Velcro tab (with stitching) sits on top of the cuff
    this.tab.quaternion.copy(this.cuff.quaternion);
    this.tab.position.copy(this.cuff.position).add(this._v[4].set(0.0, 0, -0.063).applyQuaternion(this.cuff.quaternion));
    this.tabStitch.quaternion.copy(this.tab.quaternion);
    this.tabStitch.position.copy(this.cuff.position).add(this._v[4].set(0.0, 0, -0.0685).applyQuaternion(this.cuff.quaternion));
  }

  // legs: eye (world), body yaw, feet [{x,y,z,pitch}], crouch; lookYaw/lean only drive the shadow proxy
  updateLegs(eye, yaw, feet, crouch, lookYaw = 0, lean = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const fwd = new THREE.Vector3(-s, 0, -c), right = new THREE.Vector3(c, 0, -s);
    // shadow proxy: torso follows the path, head/shoulders turn a little with the look
    this.ghost.position.copy(eye);
    this.ghost.rotation.set(0, yaw + lookYaw * 0.35, -lean * 0.18, 'YXZ');
    this.ghost.position.y -= crouch * 0.5;
    for (let k = 0; k < 2; k++) {
      const L = this.legs[k], f = feet[k];
      const hip = new THREE.Vector3().copy(eye).addScaledVector(UP, -0.72 + crouch * 0.1).addScaledVector(right, k ? 0.12 : -0.12).addScaledVector(fwd, -0.2);
      const ankle = new THREE.Vector3(f.x, f.y + 0.13, f.z).addScaledVector(fwd, 0.04);
      const d = new THREE.Vector3().subVectors(ankle, hip); const D = d.length();
      const along = D * 0.5, h = 0.04 + Math.max(0, 0.84 - D) * 0.6;
      const dir = d.clone().normalize();
      const bend = fwd.clone().sub(dir.clone().multiplyScalar(fwd.dot(dir))).normalize();
      const knee = hip.clone().addScaledVector(dir, along).addScaledVector(bend, h);
      seg(L.thigh, hip, knee); seg(L.shin, knee, ankle); L.knee.position.copy(knee);
      // knee panel faces the bend direction
      L.kneePad.position.copy(knee); L.kneePad.lookAt(knee.clone().add(bend));
      // gaiter straps around the calf
      const sd = new THREE.Vector3().subVectors(ankle, knee), sl = sd.length(); sd.normalize();
      L.gStraps.forEach(({ s: st, b }, j) => {
        const tt = j === 0 ? 0.42 : 0.74, p = knee.clone().addScaledVector(sd, sl * tt);
        const r = 0.056 + 0.02 * Math.pow(tt, 3) + 0.006 * Math.exp(-sq((tt - 0.55) / 0.15));
        st.position.copy(p); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sd); st.scale.set(r * 1.13, r * 0.93, r);
        b.position.copy(p).addScaledVector(right, (k ? 1 : -1) * r * 1.12); b.quaternion.copy(st.quaternion);
      });
      L.boot.position.set(f.x, f.y + 0.035, f.z);
      L.boot.rotation.set(f.pitch || 0, yaw + (k ? -0.06 : 0.06), f.roll || 0, 'YXZ');
    }
  }
}
