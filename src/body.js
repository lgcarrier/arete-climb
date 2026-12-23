// First-person body: sculpted Gore-Tex forearm (wrinkled, organic cross-section, Velcro cuff), leather/neoprene
// glove with fingers wrapped around a green anodised steel ice axe (camera space), and IK legs with wrinkled
// gaiters, rugged mountaineering boots and steel crampons (world space).
import * as THREE from 'three';
import { noise2 } from './noise.js';

const UP = new THREE.Vector3(0, 1, 0);
function seg(mesh, a, b) { // orient a unit Y-shape between a and b
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  mesh.scale.set(1, len, 1);
}

// Organic fabric tube, unit length on Y (-0.5..0.5). r0 at the bottom, r1 at the top; folds bunch near 'bunch' (0..1).
function fabricTube({ r0, r1, ax = 1.12, az = 0.9, seg: S = 32, rings = 48, fold = 0.05, bunch = 0.85, seed = 1, uvRep = [2, 1.5], bulge = 0 }) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= S; i++) {
      const u = i / S, th = u * Math.PI * 2;
      let r = THREE.MathUtils.lerp(r0, r1, t) * (1 + bulge * Math.sin(Math.PI * t));
      const env = 0.35 + 0.65 * Math.exp(-((t - bunch) * (t - bunch)) / 0.05);
      const w = Math.sin(t * Math.PI * 11 + 1.6 * Math.sin(th * 2 + t * 6 + seed) + seed) * 0.6 + noise2(Math.cos(th) * 1.3 + seed * 7, Math.sin(th) * 1.3 + t * 9) * 0.6;
      r *= 1 + fold * env * w + 0.012 * noise2(th * 3 + seed, t * 30);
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

function tex(url, srgb, rep) {
  const t = new THREE.TextureLoader().load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 4;
  return t;
}

export class Body {
  constructor(scene, camera) {
    this.camera = camera;
    const fabA = tex('./assets/fabric_albedo.jpg', true, 1), fabN = tex('./assets/fabric_normal.jpg', false, 1);
    const fabN2 = tex('./assets/fabric_normal.jpg', false, 3);
    const glA = tex('./assets/glove_albedo.jpg', true, 1.5), glN = tex('./assets/glove_normal.jpg', false, 1.5);
    const glN2 = tex('./assets/glove_normal.jpg', false, 4);
    const jacket = new THREE.MeshPhysicalMaterial({ map: fabA, normalMap: fabN, normalScale: new THREE.Vector2(1.1, 1.1), color: 0xffffff, roughness: 0.6, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xff8a5a) });
    const velcro = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.92, normalMap: fabN2, normalScale: new THREE.Vector2(1.6, 1.6) });
    const glove = new THREE.MeshStandardMaterial({ map: glA, normalMap: glN, normalScale: new THREE.Vector2(1.2, 1.2), color: 0xb0b0b0, roughness: 0.62 });
    const gloveCuff = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.85, normalMap: fabN2 });
    const shaftMat = new THREE.MeshPhysicalMaterial({ color: 0x2f8f3c, metalness: 0.75, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.25 });
    const steel = new THREE.MeshPhysicalMaterial({ color: 0xc4c9d1, metalness: 1, roughness: 0.27, normalMap: fabN2, normalScale: new THREE.Vector2(0.06, 0.06) });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.88, normalMap: glN2, normalScale: new THREE.Vector2(1.4, 1.4) });
    this.mats = { steel };

    // ---------- arm + axe (camera space) ----------
    this.arm = new THREE.Group(); scene.add(this.arm);
    const axe = this.axe = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0132, 0.6, 18, 1), shaftMat); shaft.position.y = -0.3;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0172, 0.0166, 0.17, 18), rubber); grip.position.y = -0.47;
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.012, 0.03, 14), steel); ferrule.position.y = -0.612;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.05, 10), steel); spike.rotation.x = Math.PI; spike.position.y = -0.652;
    // head: curved serrated pick forward (-Z), adze back (+Z)
    const pickShape = new THREE.Shape();
    pickShape.moveTo(0, 0.02); pickShape.quadraticCurveTo(0.13, 0.022, 0.255, -0.05); pickShape.lineTo(0.246, -0.064);
    const teeth = 9;
    for (let i = 0; i <= teeth; i++) { // serrations on the underside, tip -> head
      const u = i / teeth, x = 0.24 - u * 0.12, yb = -0.058 + u * 0.026;
      pickShape.lineTo(x, yb); pickShape.lineTo(x - 0.0065, yb + 0.0075);
    }
    pickShape.quadraticCurveTo(0.06, -0.016, 0, -0.024); pickShape.lineTo(0, 0.02);
    const pickGeo = new THREE.ExtrudeGeometry(pickShape, { depth: 0.01, bevelEnabled: true, bevelSize: 0.0018, bevelThickness: 0.0022, bevelSegments: 2, curveSegments: 14 });
    pickGeo.translate(0, 0, -0.005);
    const pick = new THREE.Mesh(pickGeo, steel); pick.rotation.y = Math.PI / 2;
    const adzeShape = new THREE.Shape();
    adzeShape.moveTo(0, 0.017); adzeShape.quadraticCurveTo(0.06, 0.012, 0.104, -0.002); adzeShape.lineTo(0.112, -0.016); adzeShape.quadraticCurveTo(0.05, -0.012, 0, -0.02);
    const adzeGeo = new THREE.ExtrudeGeometry(adzeShape, { depth: 0.044, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 10 });
    adzeGeo.translate(0, 0, -0.022);
    const adze = new THREE.Mesh(adzeGeo, steel); adze.rotation.y = -Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.055, 0.052, 2, 2, 2), steel);
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.032, 12), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 })); hole.rotation.z = Math.PI / 2; hole.position.set(0, 0.005, 0.0);
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.034, 8), steel); rivet.rotation.z = Math.PI / 2; rivet.position.y = -0.03;
    const head = new THREE.Group(); head.add(pick, adze, cap, hole, rivet); head.position.y = 0.005;
    axe.add(shaft, grip, ferrule, spike, head);
    // glove: palm/back of hand on +X, fingers wrap the shaft through -Z to -X
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 18), glove); palm.scale.set(0.82, 1.32, 0.95); palm.position.set(0.026, -0.078, 0.008);
    const knuckles = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.07, 6, 12), glove); knuckles.position.set(0.024, -0.072, -0.03); knuckles.scale.set(1.15, 1, 1);
    hand.add(palm, knuckles);
    const phal = new THREE.CapsuleGeometry(1, 1.6, 5, 12);
    for (let i = 0; i < 4; i++) {
      const y = -0.036 - i * 0.0235, R = 0.0265 - (i === 3 ? 0.002 : 0), fr = (i === 3 ? 0.0092 : 0.0105);
      const angs = [-0.35, -1.25, -2.15];
      angs.forEach((a, k) => {
        const f = new THREE.Mesh(phal, glove);
        const ang = a - i * 0.05;
        f.position.set(Math.cos(ang) * R, y, Math.sin(ang) * R);
        f.scale.set(fr, fr * (k === 2 ? 0.75 : 0.95), fr * 1.02);
        f.quaternion.setFromUnitVectors(UP, new THREE.Vector3(-Math.sin(ang), 0.06, Math.cos(ang)).normalize());
        f.rotateY(0.1);
        hand.add(f);
      });
    }
    const thumbA = new THREE.Mesh(phal, glove); thumbA.scale.set(0.012, 0.016, 0.012); thumbA.position.set(0.008, -0.03, 0.032); thumbA.rotation.set(0.2, 0, 1.15);
    const thumbB = new THREE.Mesh(phal, glove); thumbB.scale.set(0.011, 0.012, 0.011); thumbB.position.set(-0.02, -0.04, 0.03); thumbB.rotation.set(0.35, 0.3, 1.5);
    hand.add(thumbA, thumbB);
    const gaunt = new THREE.Mesh(fabricTube({ r0: 0.047, r1: 0.042, ax: 1.05, az: 0.95, fold: 0.04, bunch: 0.3, seed: 4, uvRep: [3, 2] }), gloveCuff);
    seg(gaunt, new THREE.Vector3(0.03, -0.185, 0.045), new THREE.Vector3(0.026, -0.095, 0.02));
    hand.add(gaunt);
    axe.add(hand);
    // forearm: sculpted Gore-Tex sleeve + Velcro cuff strap
    this.sleeve = new THREE.Mesh(fabricTube({ r0: 0.064, r1: 0.054, fold: 0.06, bunch: 0.82, seed: 2, uvRep: [2, 2.2], bulge: 0.06 }), jacket);
    this.cuff = new THREE.Mesh(fabricTube({ r0: 0.058, r1: 0.056, fold: 0.015, bunch: 0.5, seed: 9, rings: 8, uvRep: [4, 0.4] }), velcro);
    this.tab = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.008, 2, 2, 1), velcro);
    axe.scale.setScalar(0.88);
    this.upper = new THREE.Mesh(fabricTube({ r0: 0.074, r1: 0.066, fold: 0.05, bunch: 0.15, seed: 5, uvRep: [2, 2] }), jacket);
    this.elbowJ = new THREE.Mesh(new THREE.SphereGeometry(0.066, 24, 16), jacket);
    this.arm.add(axe, this.sleeve, this.cuff, this.tab, this.upper, this.elbowJ);
    this.arm.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });

    // ---------- legs + boots (world) ----------
    const pants = new THREE.MeshPhysicalMaterial({ color: 0x343b47, roughness: 0.72, normalMap: fabN, normalScale: new THREE.Vector2(1.2, 1.2), sheen: 0.3, sheenColor: new THREE.Color(0x6a7486) });
    const gaiter = new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 0.8, normalMap: fabN2, normalScale: new THREE.Vector2(1.3, 1.3) });
    const bootMat = new THREE.MeshStandardMaterial({ map: fabA, color: 0xffc070, roughness: 0.55, normalMap: glN2, normalScale: new THREE.Vector2(0.8, 0.8) });
    const bootBlack = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.6, normalMap: glN, normalScale: new THREE.Vector2(1, 1) });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.95, normalMap: glN2 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x23409a, roughness: 0.75, normalMap: fabN2 });
    this.legs = [];
    const spikeGeo = new THREE.ConeGeometry(0.0062, 0.042, 7); spikeGeo.rotateX(Math.PI);
    for (let k = 0; k < 2; k++) {
      const thigh = new THREE.Mesh(fabricTube({ r0: 0.068, r1: 0.075, fold: 0.05, bunch: 0.1, seed: 11 + k, uvRep: [2, 2] }), pants);
      const shin = new THREE.Mesh(fabricTube({ r0: 0.062, r1: 0.055, fold: 0.07, bunch: 0.2, seed: 21 + k, uvRep: [2, 2] }), gaiter);
      const boot = new THREE.Group();
      // rugged upper: shaped capsule body + toe box + ankle collar
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.2, 8, 20), bootMat); upper.rotation.x = Math.PI / 2; upper.scale.set(1.08, 1, 0.92); upper.position.set(0, 0.06, -0.045);
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 14), bootBlack); toe.scale.set(1.0, 0.64, 1.05); toe.position.set(0, 0.042, -0.172);
      const rand = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.2, 6, 20), bootBlack); rand.rotation.x = Math.PI / 2; rand.scale.set(1.04, 1, 0.34); rand.position.set(0, 0.034, -0.045);
      const ankle = new THREE.Mesh(fabricTube({ r0: 0.064, r1: 0.06, fold: 0.03, bunch: 0.6, seed: 31 + k, rings: 12, uvRep: [2, 0.6] }), bootMat); ankle.scale.y = 0.16; ankle.position.set(0, 0.15, 0.035);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 8, 24), bootBlack); collar.rotation.x = Math.PI / 2; collar.position.set(0, 0.226, 0.035);
      const lace = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.16), bootBlack); lace.position.set(0, 0.112, -0.07); lace.rotation.x = -0.32;
      const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.21, 4, 20), soleMat); sole.rotation.x = Math.PI / 2; sole.scale.set(1.02, 1, 0.3); sole.position.set(0, 0.016, -0.045);
      boot.add(upper, toe, rand, ankle, collar, lace, sole);
      // steel crampon: side rails, linking bar, toe + heel bails, 10 down points, 2 front points
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.014, 0.12), steel);
      for (const sx of [1, -1]) for (const z of [-0.12, 0.04]) { const r = rail.clone(); r.position.set(sx * 0.057, 0.004, z); boot.add(r); }
      const link = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.06), steel); link.position.set(0, -0.004, -0.04); boot.add(link);
      const bail = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0032, 6, 20, Math.PI), steel); bail.rotation.set(-Math.PI / 2 + 0.5, 0, 0); bail.position.set(0, 0.03, -0.17); boot.add(bail);
      const heel = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.0035, 6, 20, Math.PI), steel); heel.rotation.set(Math.PI / 2 + 0.3, 0, Math.PI); heel.position.set(0, 0.05, 0.085); boot.add(heel);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.007, 6, 24), strapMat); strap.rotation.x = Math.PI / 2; strap.position.set(0, 0.12, 0.01); strap.scale.set(1, 1.2, 1); boot.add(strap);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.016, 0.006), steel); buckle.position.set(0.07, 0.12, 0.0); buckle.rotation.y = Math.PI / 2; boot.add(buckle);
      for (const [x, z] of [[0.058, -0.17], [-0.058, -0.17], [0.059, -0.11], [-0.059, -0.11], [0.058, -0.05], [-0.058, -0.05], [0.055, 0.04], [-0.055, 0.04], [0.04, 0.095], [-0.04, 0.095]]) {
        const sp = new THREE.Mesh(spikeGeo, steel); sp.position.set(x, -0.02, z); sp.rotation.z = Math.sign(x) * 0.12; boot.add(sp);
      }
      for (const x of [0.021, -0.021]) {
        const fp = new THREE.Mesh(new THREE.ConeGeometry(0.0075, 0.058, 4), steel); fp.rotation.x = -Math.PI / 2 - 0.32; fp.position.set(x, -0.002, -0.235); fp.scale.set(1, 1, 0.45); boot.add(fp);
      }
      boot.scale.setScalar(1.12);
      boot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      thigh.castShadow = shin.castShadow = true; thigh.receiveShadow = shin.receiveShadow = true;
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.066, 18, 12), pants); knee.castShadow = true;
      scene.add(thigh, shin, boot, knee);
      this.legs.push({ thigh, shin, boot, knee });
    }
    this.torso = new THREE.Mesh(fabricTube({ r0: 0.2, r1: 0.19, fold: 0.04, seed: 41 }), jacket);
    this.torso.castShadow = true;
    this.torso.visible = false; scene.add(this.torso);
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]; this._m = new THREE.Matrix4();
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
    const wrist = this._v[0].set(0.028, -0.175, 0.045).multiplyScalar(0.88).applyQuaternion(this.axe.quaternion).add(hand);
    const elbow = this._v[1].set(0.4, -0.42 + p * 0.03, -0.2);
    seg(this.sleeve, elbow, this._v[2].copy(wrist).lerp(elbow, -0.04));
    seg(this.upper, this._v[2].set(0.38, -0.3, 0.22), elbow); this.elbowJ.position.copy(elbow);
    seg(this.cuff, this._v[3].copy(wrist).lerp(elbow, 0.02), this._v[4].copy(wrist).lerp(elbow, 0.13));
    // Velcro tab sits on top of the cuff
    this.tab.quaternion.copy(this.cuff.quaternion);
    this.tab.position.copy(this.cuff.position).add(this._v[4].set(0.0, 0, -0.062).applyQuaternion(this.cuff.quaternion));
  }

  // legs: hip origin (world), yaw, feet [{x,y,z,lift,pitch}]
  updateLegs(eye, yaw, feet, crouch) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const fwd = new THREE.Vector3(-s, 0, -c), right = new THREE.Vector3(c, 0, -s);
    this.torso.position.copy(eye).addScaledVector(UP, -0.55).addScaledVector(fwd, -0.16);
    this.torso.rotation.set(0, yaw, 0); this.torso.scale.y = 0.5;
    for (let k = 0; k < 2; k++) {
      const L = this.legs[k], f = feet[k];
      const hip = new THREE.Vector3().copy(eye).addScaledVector(UP, -0.72 + crouch * 0.1).addScaledVector(right, k ? 0.12 : -0.12).addScaledVector(fwd, -0.2);
      const ankle = new THREE.Vector3(f.x, f.y + 0.12, f.z).addScaledVector(fwd, 0.035);
      const d = new THREE.Vector3().subVectors(ankle, hip); const D = d.length();
      const along = D * 0.5, h = 0.04 + Math.max(0, 0.84 - D) * 0.6;
      const dir = d.clone().normalize();
      const bend = fwd.clone().sub(dir.clone().multiplyScalar(fwd.dot(dir))).normalize();
      const knee = hip.clone().addScaledVector(dir, along).addScaledVector(bend, h);
      seg(L.thigh, hip, knee); seg(L.shin, knee, ankle); L.knee.position.copy(knee);
      L.boot.position.set(f.x, f.y + 0.035, f.z);
      L.boot.rotation.set(f.pitch || 0, yaw + (k ? -0.06 : 0.06), f.roll || 0, 'YXZ');
    }
  }
}
