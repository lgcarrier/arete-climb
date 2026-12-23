// First-person body: Gore-Tex sleeve + insulated glove + green-shafted ice axe (camera space),
// and IK legs with cramponed mountaineering boots (world space).
import * as THREE from 'three';
import { heightAt, normalAt } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);
function seg(mesh, a, b) { // orient a unit Y-cylinder between a and b
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  mesh.scale.set(1, len, 1);
}

function fabricMaterial(color, rough = 0.62) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(color).multiplyScalar(1.4) });
  m.onBeforeCompile = (sh) => { // ripstop weave + crease shading
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float rip = step(0.92, fract(vOP.x*180.0)) + step(0.92, fract(vOP.y*180.0));
        float crease = sin(vOP.y*45.0 + sin(vOP.x*30.0)*2.0)*0.5+0.5;
        diffuseColor.rgb *= (1.0 - 0.06*min(rip,1.0)) * mix(0.82, 1.05, crease);`);
  };
  return m;
}

export class Body {
  constructor(scene, camera) {
    this.camera = camera;
    const jacket = fabricMaterial(0xc8361a, 0.58);
    const jacketDark = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.8 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.72 });
    const gloveGrip = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.9 });
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x2f8a3a, metalness: 0.55, roughness: 0.3 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xa3a9b2, metalness: 1, roughness: 0.3 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
    this.mats = { steel };

    // ---------- arm + axe (child of camera) ----------
    this.arm = new THREE.Group(); scene.add(this.arm); // follows yaw fully, pitch partially (so looking down reveals the planted axe)
    const axe = this.axe = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0135, 0.6, 14), shaftMat); shaft.position.y = -0.3;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.016, 0.16, 14), rubber); grip.position.y = -0.48;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.06, 10), steel); spike.rotation.x = Math.PI; spike.position.y = -0.63;
    // head: curved pick forward (-Z), adze back (+Z)
    const pickShape = new THREE.Shape();
    pickShape.moveTo(0, 0.018); pickShape.quadraticCurveTo(0.12, 0.02, 0.25, -0.045); pickShape.lineTo(0.245, -0.06);
    pickShape.quadraticCurveTo(0.12, -0.012, 0, -0.022); pickShape.lineTo(0, 0.018);
    const pickGeo = new THREE.ExtrudeGeometry(pickShape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1, curveSegments: 12 });
    pickGeo.translate(0, 0, -0.006);
    const pick = new THREE.Mesh(pickGeo, steel); pick.rotation.y = Math.PI / 2; // +X -> -Z
    const adzeShape = new THREE.Shape();
    adzeShape.moveTo(0, 0.016); adzeShape.lineTo(0.1, 0.004); adzeShape.lineTo(0.112, -0.012); adzeShape.lineTo(0, -0.018);
    const adzeGeo = new THREE.ExtrudeGeometry(adzeShape, { depth: 0.042, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 });
    adzeGeo.translate(0, 0, -0.021);
    const adze = new THREE.Mesh(adzeGeo, steel); adze.rotation.y = -Math.PI / 2; // +X -> +Z
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.05, 0.05), steel); cap.position.y = 0.0;
    const head = new THREE.Group(); head.add(pick, adze, cap); head.position.y = 0.005;
    axe.add(shaft, grip, spike, head);
    // glove wrapped around the shaft just under the head
    const hand = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 18, 14), glove); palm.scale.set(1.05, 1.25, 0.95); palm.position.set(0.012, -0.075, 0.004);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0155, 0.035, 4, 10), glove);
      f.rotation.z = Math.PI / 2; f.position.set(-0.012, -0.04 - i * 0.026, -0.03); f.scale.set(1, 1.1, 1);
      hand.add(f);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.045, 4, 10), glove); thumb.position.set(-0.03, -0.035, 0.018); thumb.rotation.set(0.4, 0, 0.9);
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.05), gloveGrip); knuckle.position.set(0.045, -0.08, -0.005);
    hand.add(palm, thumb, knuckle);
    axe.add(hand);
    // forearm sleeve + cuff
    this.sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.049, 1, 20, 6), jacket);
    this.cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.053, 1, 18), jacketDark);
    axe.scale.setScalar(0.88);
    this.upper = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.06, 1, 20), jacket);
    this.elbowJ = new THREE.Mesh(new THREE.SphereGeometry(0.06, 18, 12), jacket);
    this.arm.add(axe, this.sleeve, this.cuff, this.upper, this.elbowJ);
    this.arm.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });

    // ---------- legs + boots (world) ----------
    const pants = fabricMaterial(0x3d4756, 0.72);
    const gaiter = fabricMaterial(0x23272e, 0.8);
    const bootMat = fabricMaterial(0xd0581e, 0.55);
    const bootTrim = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.95 });
    this.legs = [];
    for (let k = 0; k < 2; k++) {
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.058, 1, 16), pants);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 1, 16), gaiter);
      const boot = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.2, 6, 16), bootMat); upper.rotation.x = Math.PI / 2; upper.scale.set(1.05, 1, 0.85); upper.position.set(0, 0.055, -0.04);
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), bootTrim); toe.scale.set(1.0, 0.62, 1.0); toe.position.set(0, 0.04, -0.17);
      const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.17, 16), bootMat); ankle.position.set(0, 0.14, 0.035);
      const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.03, 16), bootTrim); trim.position.set(0, 0.2, 0.035);
      const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.21, 4, 16), soleMat); sole.rotation.x = Math.PI / 2; sole.scale.set(1, 1, 0.32); sole.position.set(0, 0.02, -0.045);
      boot.add(upper, toe, ankle, trim, sole);
      // crampon: frame + 10 down spikes + 2 front points
      const bar1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.006, 0.012), steel); bar1.position.set(0, 0.002, -0.14);
      const bar2 = bar1.clone(); bar2.position.z = 0.07;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.3), steel);
      const r1 = rail.clone(); r1.position.set(0.055, 0.002, -0.045); const r2 = rail.clone(); r2.position.set(-0.055, 0.002, -0.045);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.006, 6, 20), new THREE.MeshStandardMaterial({ color: 0x2a3a8a, roughness: 0.7 })); strap.rotation.x = Math.PI / 2; strap.position.set(0, 0.11, 0.0); strap.scale.set(1, 1.15, 1);
      boot.add(bar1, bar2, r1, r2, strap);
      const spikeGeo = new THREE.ConeGeometry(0.0065, 0.04, 6); spikeGeo.rotateX(Math.PI);
      for (const [x, z] of [[0.055, -0.17], [-0.055, -0.17], [0.056, -0.09], [-0.056, -0.09], [0.055, -0.02], [-0.055, -0.02], [0.052, 0.06], [-0.052, 0.06], [0.035, 0.09], [-0.035, 0.09]]) {
        const sp = new THREE.Mesh(spikeGeo, steel); sp.position.set(x, -0.018, z); boot.add(sp);
      }
      for (const x of [0.022, -0.022]) {
        const fp = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.05, 6), steel); fp.rotation.x = -Math.PI / 2 - 0.3; fp.position.set(x, 0.0, -0.225); boot.add(fp);
      }
      boot.scale.setScalar(1.12);
      boot.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      thigh.castShadow = shin.castShadow = true;
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), pants); knee.castShadow = true;
      scene.add(thigh, shin, boot, knee);
      this.legs.push({ thigh, shin, boot, knee });
    }
    // torso hem (only visible when looking far down)
    this.torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.2, 0.5, 20), jacket);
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
      THREE.MathUtils.lerp(-0.16, -0.36, p) + bobY,
      THREE.MathUtils.lerp(-0.56, -0.72, p));
    hand.y += swing * (1 - swing) * 0.5; // wind-up before driving the spike down
    this.axe.position.copy(hand);
    const dir = this._v[0].set(THREE.MathUtils.lerp(-0.42, -0.08, p), THREE.MathUtils.lerp(-0.8, -0.96, p), THREE.MathUtils.lerp(-0.2, -0.16, p)).normalize();
    const yA = this._v[1].copy(dir).negate();
    const pick = this._v[2].set(-1, 0.25 + bobX, -0.55).normalize();
    const zA = this._v[3].copy(pick).addScaledVector(yA, -pick.dot(yA)).normalize().negate();
    const xA = this._v[4].crossVectors(yA, zA);
    this._m.makeBasis(xA, yA, zA); this.axe.quaternion.setFromRotationMatrix(this._m);
    // wrist & elbow
    const wrist = this._v[0].set(0.02, -0.12, 0.035).applyQuaternion(this.axe.quaternion).add(hand);
    const elbow = this._v[1].set(0.4, -0.42 + p * 0.03, -0.24);
    seg(this.sleeve, elbow, this._v[2].copy(wrist).lerp(elbow, -0.05));
    seg(this.upper, this._v[2].set(0.36, -0.28, 0.2), elbow); this.elbowJ.position.copy(elbow);
    seg(this.cuff, this._v[3].copy(wrist).lerp(elbow, 0.0), this._v[4].copy(wrist).lerp(elbow, 0.12));
    this.cuff.scale.x = this.cuff.scale.z = 1.0;
  }

  // legs: hip origin (world), yaw, feet [{x,y,z,lift,pitch}]
  updateLegs(eye, yaw, feet, crouch) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const fwd = new THREE.Vector3(-s, 0, -c), right = new THREE.Vector3(c, 0, -s);
    this.torso.position.copy(eye).addScaledVector(UP, -0.55).addScaledVector(fwd, -0.16);
    this.torso.rotation.set(0, yaw, 0);
    for (let k = 0; k < 2; k++) {
      const L = this.legs[k], f = feet[k];
      const hip = new THREE.Vector3().copy(eye).addScaledVector(UP, -0.72 + crouch * 0.1).addScaledVector(right, k ? 0.12 : -0.12).addScaledVector(fwd, -0.2);
      const ankle = new THREE.Vector3(f.x, f.y + 0.1, f.z).addScaledVector(fwd, 0.035);
      const d = new THREE.Vector3().subVectors(ankle, hip); const D = d.length();
      const along = D * 0.5, h = 0.04 + Math.max(0, 0.84 - D) * 0.6; // near-straight legs, slight knee flex
      const dir = d.clone().normalize();
      const bend = fwd.clone().sub(dir.clone().multiplyScalar(fwd.dot(dir))).normalize();
      const knee = hip.clone().addScaledVector(dir, along).addScaledVector(bend, h);
      seg(L.thigh, hip, knee); seg(L.shin, knee, ankle); L.knee.position.copy(knee);
      L.boot.position.set(f.x, f.y, f.z);
      L.boot.rotation.set(f.pitch || 0, yaw + (k ? -0.06 : 0.06), f.roll || 0, 'YXZ');
    }
  }
}
