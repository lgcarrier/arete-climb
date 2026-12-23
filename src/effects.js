// Bad weather: multi-depth wind-driven snowstorm (GPU), spindrift plumes tearing off the crest, distant squall
// veils and crampon / axe spray. Every particle samples the mountain shadow, so blowing snow glows warm in the
// sun and goes cold slate-blue inside the needle's shadow.
import * as THREE from 'three';
import { shared, MTN_GLSL } from './shaders.js';
import { heightAt, crestX, crestW, crestY, trenchC } from './world.js';

const COMMON_V = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
`;
const COMMON_F = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDir;
` + MTN_GLSL + /* glsl */`
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y)*p3.z); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbmW(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*vn2(p); p = p*2.07 + vec2(3.1, 1.7); a *= 0.5; } return s; }
vec3 snowLight(vec3 W, float sunK){
  float lit = mtnShadow(W, 0.85);
  vec3 V = normalize(W - cameraPosition);
  float fwd = pow(max(dot(V, uSunDir), 0.0), 6.0);
  vec3 shadeC = vec3(0.42, 0.53, 0.74);
  vec3 sunC = vec3(1.0, 0.93, 0.82)*(1.7 + fwd*2.5)*sunK;
  return mix(shadeC, sunC, lit);
}
`;
const sharedU = () => ({ uSunDir: shared.uSunDir, uMtnTex: shared.uMtnTex, uMtnMat0: shared.uMtnMat0, uMtnMat1: shared.uMtnMat1, uMtnP: shared.uMtnP });

// ---------- motion-streaked flakes in a box that wraps around the camera ----------
class FlakeLayer {
  constructor(scene, { count, box, size, streak, alpha, swirl, speed = 1, fall = 0.6 }) {
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position);
    const s1 = new Float32Array(count * 4), s2 = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) { s1[i] = Math.random(); s2[i] = Math.random(); }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s1, 4));
    g.setAttribute('aSeed2', new THREE.InstancedBufferAttribute(s2, 4));
    g.instanceCount = count;
    this.u = Object.assign(sharedU(), {
      uOff: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector3() }, uBox: { value: box }, uSize: { value: new THREE.Vector2(size[0], size[1]) },
      uStreak: { value: streak }, uAlpha: { value: alpha }, uSwirl: { value: swirl }, uTime: { value: 0 }, uDensity: { value: 0.5 }, uFall: { value: fall }, uSunK: { value: 1 },
    });
    this.speed = speed;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: COMMON_V + /* glsl */`
        attribute vec4 aSeed; attribute vec4 aSeed2;
        uniform vec3 uOff, uWind; uniform float uBox, uStreak, uAlpha, uSwirl, uTime, uDensity, uFall; uniform vec2 uSize;
        varying vec2 vQ; varying float vA; varying vec3 vW;
        void main(){
          float on = step(aSeed2.x, uDensity);
          float sp = 0.6 + 0.8*aSeed.w, ph = aSeed2.z*6.2831853, fr = uFall*(0.6 + 0.8*aSeed2.y);
          vec3 sw = vec3(sin(uTime*1.7 + ph)/1.7, 0.5*sin(uTime*1.25 + ph*1.7)/1.25, sin(uTime*1.05 + ph*2.3)/1.05)*uSwirl;
          vec3 p = aSeed.xyz*uBox + uOff*sp + vec3(0.0, -fr*uTime, 0.0) + sw;
          p = cameraPosition + mod(p - cameraPosition + 0.5*uBox, uBox) - 0.5*uBox;
          vec3 vel = uWind*sp + vec3(0.0, -fr, 0.0) + vec3(cos(uTime*1.7 + ph), 0.5*cos(uTime*1.25 + ph*1.7), cos(uTime*1.05 + ph*2.3))*uSwirl;
          vec4 a = viewMatrix*vec4(p, 1.0); vec4 b = viewMatrix*vec4(p - vel*uStreak, 1.0);
          vec3 ax = b.xyz - a.xyz; float L = length(ax);
          float sz = mix(uSize.x, uSize.y, aSeed2.w);
          vec3 dv = L > 1e-6 ? ax/L : vec3(0.0, 1.0, 0.0);
          float len = max(L, sz);
          vec3 sd = normalize(cross(dv, normalize(a.xyz) + vec3(1e-4)))*sz;
          vec3 v = a.xyz + dv*len*(position.y + 0.5) + sd*position.x;
          gl_Position = projectionMatrix*vec4(v, 1.0);
          float dist = -a.z;
          vA = on*uAlpha*smoothstep(uBox*0.03, uBox*0.09, dist)*(1.0 - smoothstep(uBox*0.32, uBox*0.5, length(p - cameraPosition)))*pow(sz/len, 0.3);
          if (on < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vQ = position.xy*2.0; vW = p;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: COMMON_F + /* glsl */`
        uniform float uSunK; varying vec2 vQ; varying float vA; varying vec3 vW;
        void main(){
          #include <logdepthbuf_fragment>
          float a = exp(-vQ.x*vQ.x*2.6)*(1.0 - vQ.y*vQ.y)*vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(snowLight(vW, uSunK), a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }
  update(dt, t, wind, density) {
    this.u.uOff.value.addScaledVector(wind, dt * this.speed);
    this.u.uWind.value.copy(wind).multiplyScalar(this.speed);
    this.u.uTime.value = t; this.u.uDensity.value = density;
  }
}

// ---------- billboard puffs (spindrift plumes + squall veils) ----------
function puffMaterial(veil) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign(sharedU(), { uTime: { value: 0 }, uWindX: { value: 1 }, uOpacity: { value: 1 } }),
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    defines: veil ? { VEIL: '' } : {},
    vertexShader: COMMON_V + /* glsl */`
      attribute vec4 aP; attribute vec4 aS; // aP: xyz centre, w size | aS: x alpha, y rot/seed, z aspect (veil), w stretch
      varying vec2 vUv; varying float vA; varying vec3 vW; varying float vSeed;
      void main(){
        vec2 q = position.xy;
#ifdef VEIL
        vec3 toC = cameraPosition - aP.xyz; toC.y = 0.0; toC = normalize(toC);
        vec3 r = normalize(vec3(-toC.z, 0.0, toC.x));
        vec3 w = aP.xyz + r*q.x*aP.w*aS.z + vec3(0.0, 1.0, 0.0)*q.y*aP.w;
        vec4 mv = viewMatrix*vec4(w, 1.0); vW = w;
#else
        float c = cos(aS.y*6.2831853), s = sin(aS.y*6.2831853);
        vec2 rq = vec2(q.x*aS.w, q.y);
        rq = vec2(c*rq.x - s*rq.y, s*rq.x + c*rq.y);
        vec4 mv = viewMatrix*vec4(aP.xyz, 1.0); mv.xy += rq*aP.w;
        vW = aP.xyz + (inverse(mat3(viewMatrix))*vec3(rq*aP.w, 0.0));
#endif
        gl_Position = projectionMatrix*mv;
        vUv = q + 0.5; vSeed = aS.y;
        vA = aS.x*smoothstep(1.2, 5.0, -mv.z);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: COMMON_F + /* glsl */`
      uniform float uTime, uWindX, uOpacity;
      varying vec2 vUv; varying float vA; varying vec3 vW; varying float vSeed;
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p = vUv - 0.5;
#ifdef VEIL
        float edge = smoothstep(0.5, 0.18, abs(p.x))*smoothstep(0.5, 0.1, abs(p.y));
        float n = fbmW(vec2(vUv.x*3.0 - uTime*0.09*uWindX + vSeed*17.0, vUv.y*1.4 + vSeed*5.0));
        float n2 = fbmW(vec2(vUv.x*9.0 - uTime*0.3*uWindX, vUv.y*5.0 + uTime*0.05));
        float a = smoothstep(0.38, 0.85, n*0.75 + n2*0.4)*edge;
#else
        float r = length(p)*2.0;
        float n = fbmW(p*3.2 + vSeed*31.0 + vec2(uTime*0.4, 0.0));
        float a = smoothstep(1.0, 0.15, r + (n - 0.5)*0.9);
        a *= 0.55 + 0.6*n;
#endif
        a *= vA*uOpacity;
        if (a < 0.003) discard;
        vec3 col = snowLight(vW, 0.85);
        col *= 0.88 + 0.12*vUv.y; // faint self-shadow at the bottom of the puff
        gl_FragColor = vec4(col, a);
      }`,
  });
}
class Puffs {
  constructor(scene, n, veil) {
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position);
    this.P = new Float32Array(n * 4); this.S = new Float32Array(n * 4);
    this.aP = new THREE.InstancedBufferAttribute(this.P, 4); this.aS = new THREE.InstancedBufferAttribute(this.S, 4);
    this.aP.setUsage(THREE.DynamicDrawUsage); this.aS.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP', this.aP); g.setAttribute('aS', this.aS); g.instanceCount = n;
    this.mat = puffMaterial(veil);
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = veil ? 3 : 4;
    this.n = n; scene.add(this.mesh);
  }
  flush() { this.aP.needsUpdate = true; this.aS.needsUpdate = true; }
}

export class Weather {
  constructor(scene, tier = 'high') {
    const lo = tier === 'low';
    this.near = new FlakeLayer(scene, { count: lo ? 2000 : 4000, box: 9, size: [0.012, 0.026], streak: 0.006, alpha: 1.0, swirl: 0.35, speed: 1.15 });
    this.mid = new FlakeLayer(scene, { count: lo ? 2000 : 4200, box: 44, size: [0.05, 0.1], streak: 0.005, alpha: 0.75, swirl: 0.8, speed: 1.0 });
    this.far = new FlakeLayer(scene, { count: lo ? 1200 : 2600, box: 170, size: [0.35, 0.7], streak: 0.0025, alpha: 0.35, swirl: 2.0, speed: 0.9, fall: 0.4 });
    this.wind = new THREE.Vector3();
    // spindrift plumes torn off the crest
    this.drift = new Puffs(scene, lo ? 260 : 520, false);
    this.dl = new Float32Array(this.drift.n); this.dL = new Float32Array(this.drift.n); this.dv = new Float32Array(this.drift.n * 3); this.dsz = new Float32Array(this.drift.n);
    this.spawnAcc = 0; this.di = 0;
    for (let i = 0; i < this.drift.n; i++) this.drift.P[i * 4 + 1] = -1e5;
    // distant squall veils
    this.veils = new Puffs(scene, lo ? 14 : 26, true);
    this.vs = [];
    for (let i = 0; i < this.veils.n; i++) this.vs.push({ a: Math.random() * Math.PI * 2, r: 35 + Math.pow(Math.random(), 0.7) * 260, y: (Math.random() - 0.4) * 50, w: 40 + Math.random() * 90, h: 16 + Math.random() * 28, seed: Math.random(), init: false, x: 0, z: 0 });
    // crampon / axe spray bursts
    this.np = 320; this.pp = new Float32Array(this.np * 3); this.pv = new Float32Array(this.np * 3); this.pl = new Float32Array(this.np); this.pi = 0;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.pp, 3));
    this.sprayMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: Object.assign(sharedU(), { uScale: { value: 600 } }),
      vertexShader: COMMON_V + /* glsl */`uniform float uScale; varying float vA; varying vec3 vW;
        void main(){ vec4 mv = modelViewMatrix*vec4(position, 1.0); gl_Position = projectionMatrix*mv; float d = -mv.z; vW = position;
          gl_PointSize = clamp(0.014*uScale/max(d, 0.01), 1.0, 7.0); vA = smoothstep(0.35, 1.6, d)*(1.0 - smoothstep(10.0, 14.0, d));
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: COMMON_F + /* glsl */`varying float vA; varying vec3 vW;
        void main(){
          #include <logdepthbuf_fragment>
          vec2 q = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(q)); gl_FragColor = vec4(snowLight(vW, 1.0), a*vA*0.95); }` });
    this.spray = new THREE.Points(pg, this.sprayMat); this.spray.frustumCulled = false;
    for (let i = 0; i < this.np; i++) this.pp[i * 3 + 1] = -1e5;
    scene.add(this.spray);
    this.storm = 0.5;
  }
  burst(p, n = 60, up = 1.6, spread = 0.9) {
    for (let k = 0; k < n; k++) {
      const i = this.pi = (this.pi + 1) % this.np;
      this.pp[i * 3] = p.x + (Math.random() - 0.5) * 0.06; this.pp[i * 3 + 1] = p.y; this.pp[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.06;
      this.pv[i * 3] = (Math.random() - 0.5) * spread; this.pv[i * 3 + 1] = Math.random() * up; this.pv[i * 3 + 2] = (Math.random() - 0.5) * spread;
      this.pl[i] = 0.6 + Math.random() * 0.7;
    }
  }
  // s: climber's distance along the crest; storm: 0..1+ (base weather + gusts)
  update(dt, cam, windX, gust, t, s = 0) {
    if (!this.warm) { this.warm = true; for (let k = 0; k < 50; k++) this.update(0.05, cam, windX, Math.max(gust, 0.6), t - (50 - k) * 0.05, s); }
    const dir = windX || 1, storm = this.storm = 0.45 + Math.min(1, gust) * 0.55;
    this.wind.set(dir * (3.2 + gust * 15), 0.25 * gust, -1.2 - gust * 1.5);
    this.near.update(dt, t, this.wind, 0.45 + 0.55 * Math.min(1, gust * 1.1));
    this.mid.update(dt, t, this.wind, 0.4 + 0.6 * Math.min(1, gust));
    this.far.update(dt, t, this.wind, 0.5 + 0.5 * Math.min(1, gust));
    // ---- spindrift: sheets of snow lifting off the windward lip and streaming over the lee side ----
    const D = this.drift, rate = 70 + gust * 520;
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      const i = this.di = (this.di + 1) % D.n;
      const ss = s - 4 + Math.pow(Math.random(), 1.6) * 60;
      const w = crestW(ss), d = -dir * (w * (0.35 + Math.random() * 0.75)) + (Math.random() - 0.5) * 0.6;
      const x = crestX(ss) + d, z = -ss;
      D.P[i * 4] = x; D.P[i * 4 + 1] = heightAt(x, z) + 0.04; D.P[i * 4 + 2] = z;
      const sp = (1.6 + gust * 7.5) * (0.55 + Math.random() * 0.9);
      this.dv[i * 3] = dir * sp; this.dv[i * 3 + 1] = 0.25 + Math.random() * 0.9 + gust * 0.8; this.dv[i * 3 + 2] = (Math.random() - 0.5) * 0.8 - 0.4;
      this.dL[i] = 1.1 + Math.random() * 1.8; this.dl[i] = 0; this.dsz[i] = 0.12 + Math.random() * 0.22;
      D.S[i * 4 + 1] = Math.random(); D.S[i * 4 + 3] = 1.4 + Math.random() * 1.4;
    }
    for (let i = 0; i < D.n; i++) {
      if (this.dl[i] >= this.dL[i]) { D.S[i * 4] = 0; continue; }
      this.dl[i] += dt; const u = this.dl[i] / this.dL[i];
      const v = this.dv; v[i * 3 + 1] += (Math.sin(t * 3 + i) * 0.6 - 0.35) * dt; v[i * 3] *= Math.exp(-dt * 0.25);
      D.P[i * 4] += v[i * 3] * dt; D.P[i * 4 + 1] += v[i * 3 + 1] * dt; D.P[i * 4 + 2] += v[i * 3 + 2] * dt;
      D.P[i * 4 + 3] = this.dsz[i] + u * (0.7 + gust * 1.1);
      D.S[i * 4] = (0.022 + 0.04 * storm) * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 0.7);
      D.S[i * 4 + 1] += dt * 0.03;
    }
    D.flush(); D.mat.uniforms.uTime.value = t;
    // ---- squall veils drifting through the valley air ----
    const V = this.veils, o = cam.position;
    this.vs.forEach((q, i) => {
      if (!q.init) { q.x = o.x + Math.cos(q.a) * q.r; q.z = o.z + Math.sin(q.a) * q.r; q.init = true; }
      q.x += this.wind.x * 0.6 * dt; q.z += this.wind.z * 0.6 * dt;
      const dx = q.x - o.x, dz = q.z - o.z, R = Math.hypot(dx, dz);
      if (R > 320) { q.a = Math.random() * Math.PI * 2; q.r = 40 + Math.random() * 240; q.x = o.x + Math.cos(q.a) * q.r; q.z = o.z + Math.sin(q.a) * q.r; }
      // keep the veil out of the ridge itself: sit in the air beside the crest
      const cs = -q.z, lat = q.x - crestX(cs);
      if (Math.abs(lat) < 28) q.x = crestX(cs) + Math.sign(lat || 1) * 28;
      let y = o.y + q.y; const gnd = heightAt(q.x, q.z);
      if (y - q.h * 0.5 < gnd + 4) y = gnd + 4 + q.h * 0.5;
      V.P[i * 4] = q.x; V.P[i * 4 + 1] = y; V.P[i * 4 + 2] = q.z; V.P[i * 4 + 3] = q.h;
      const near = Math.min(1, Math.max(0, (R - 25) / 30));
      V.S[i * 4] = (0.1 + 0.12 * q.seed) * storm * near; V.S[i * 4 + 1] = q.seed; V.S[i * 4 + 2] = q.w / q.h;
    });
    V.flush(); V.mat.uniforms.uTime.value = t; V.mat.uniforms.uWindX.value = dir;
    // ---- spray ----
    this.sprayMat.uniforms.uScale.value = innerHeight * Math.min(devicePixelRatio, 2) * 0.8;
    for (let i = 0; i < this.np; i++) {
      if (this.pl[i] <= 0) continue;
      this.pl[i] -= dt; this.pv[i * 3 + 1] -= 4.5 * dt; this.pv[i * 3] += windX * gust * 3 * dt;
      this.pp[i * 3] += this.pv[i * 3] * dt; this.pp[i * 3 + 1] += this.pv[i * 3 + 1] * dt; this.pp[i * 3 + 2] += this.pv[i * 3 + 2] * dt;
      if (this.pl[i] <= 0) this.pp[i * 3 + 1] = -1e5;
    }
    this.spray.geometry.attributes.position.needsUpdate = true;
    return storm;
  }
}
