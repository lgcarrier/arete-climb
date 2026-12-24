// Spindrift, wind streaks and snow spray bursts.
import * as THREE from 'three';
import { shared } from './shaders.js';

function flakeMaterial(size, opacity) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uSunlit: shared.uSelfLit, uSize: { value: size }, uOpacity: { value: opacity }, uScale: { value: 600 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uSize, uScale; varying float vA;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; float d = -mv.z;
        gl_PointSize = clamp(uSize*uScale/max(d,0.01), 1.0, 7.0); vA = smoothstep(0.35, 1.6, d)*(1.0 - smoothstep(10.0, 14.0, d));
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uOpacity, uSunlit; varying float vA;
      void main(){
        #include <logdepthbuf_fragment>
        vec2 q = gl_PointCoord - 0.5; float a = 1.0-smoothstep(0.0, 0.5, length(q));
        vec3 light = mix(vec3(0.12,0.17,0.25),vec3(1.55,1.44,1.32),uSunlit);
        gl_FragColor = vec4(light, a*vA*uOpacity); }`,
  });
}
export class Weather {
  constructor(scene, n = 1400) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.pos[i * 3] = (Math.random() - 0.5) * 28; this.pos[i * 3 + 1] = Math.random() * 7 - 3; this.pos[i * 3 + 2] = (Math.random() - 0.5) * 28; this.seed[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.drift = new THREE.Points(g, flakeMaterial(0.012, 0.4));
    this.drift.frustumCulled = false;
    // streaks
    this.ns = 90; this.sp = new Float32Array(this.ns * 6); this.sb = new Float32Array(this.ns * 3);
    for (let i = 0; i < this.ns; i++) { this.sb[i * 3] = (Math.random() - 0.5) * 20; this.sb[i * 3 + 1] = Math.random() * 4 - 1.5; this.sb[i * 3 + 2] = (Math.random() - 0.5) * 20; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3));
    const col = new Float32Array(this.ns * 6); for (let i = 0; i < this.ns; i++) { col[i * 6] = 0.55; col[i * 6 + 1] = 0.6; col[i * 6 + 2] = 0.68; }
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.streaks.frustumCulled = false;
    // spray bursts
    this.np = 320; this.pp = new Float32Array(this.np * 3); this.pv = new Float32Array(this.np * 3); this.pl = new Float32Array(this.np); this.pi = 0;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.pp, 3));
    this.spray = new THREE.Points(pg, flakeMaterial(0.014, 0.95));
    this.spray.frustumCulled = false;
    for (let i = 0; i < this.np; i++) this.pp[i * 3 + 1] = -1e5;
    scene.add(this.drift, this.streaks, this.spray);
  }
  burst(p, n = 60, up = 1.6, spread = 0.9) {
    for (let k = 0; k < n; k++) {
      const i = this.pi = (this.pi + 1) % this.np;
      this.pp[i * 3] = p.x + (Math.random() - 0.5) * 0.06; this.pp[i * 3 + 1] = p.y; this.pp[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.06;
      this.pv[i * 3] = (Math.random() - 0.5) * spread; this.pv[i * 3 + 1] = Math.random() * up; this.pv[i * 3 + 2] = (Math.random() - 0.5) * spread;
      this.pl[i] = 0.6 + Math.random() * 0.7;
    }
  }
  update(dt, cam, windX, gust, t) {
    const o = cam.position, P = this.pos, vx = windX * (2.5 + gust * 17), half = 14;
    for (let i = 0; i < this.n; i++) {
      const s = this.seed[i];
      P[i * 3] += (vx * (0.6 + s * 0.8) + Math.sin(t * 2 + s * 40) * 0.25) * dt;
      P[i * 3 + 1] += (Math.sin(t * 1.3 + s * 30) * 0.3 - 0.15 + gust * (s - 0.4) * 1.2) * dt;
      P[i * 3 + 2] += (Math.cos(t * 1.1 + s * 20) * 0.3) * dt;
      for (let a = 0; a < 3; a += 2) { const d = P[i * 3 + a] - o.getComponent(a); if (d > half) P[i * 3 + a] -= 2 * half; else if (d < -half) P[i * 3 + a] += 2 * half; }
      const dy = P[i * 3 + 1] - o.y; if (dy > 4) P[i * 3 + 1] -= 7; else if (dy < -3) P[i * 3 + 1] += 7;
    }
    this.drift.geometry.attributes.position.needsUpdate = true;
    this.drift.material.uniforms.uOpacity.value = 0.14 + gust * 0.53;
    this.drift.material.uniforms.uSize.value = 0.007 + gust * 0.003;
    this.spray.material.uniforms.uScale.value = this.drift.material.uniforms.uScale.value = innerHeight * Math.min(devicePixelRatio, 2) * 0.8;
    const S = this.sp, len = 0.09 + gust * 0.22;
    for (let i = 0; i < this.ns; i++) {
      this.sb[i * 3] += vx * 1.6 * dt; const d = this.sb[i * 3]; if (Math.abs(d) > 10) this.sb[i * 3] = -Math.sign(d) * 10;
      const x = o.x + this.sb[i * 3], y = o.y + this.sb[i * 3 + 1], z = o.z + this.sb[i * 3 + 2];
      S[i * 6] = x; S[i * 6 + 1] = y; S[i * 6 + 2] = z; S[i * 6 + 3] = x - Math.sign(windX || 1) * len; S[i * 6 + 4] = y; S[i * 6 + 5] = z;
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
    this.streaks.material.opacity = gust * 0.12;
    for (let i = 0; i < this.np; i++) {
      if (this.pl[i] <= 0) continue;
      this.pl[i] -= dt; this.pv[i * 3 + 1] -= 9.81 * dt; this.pv[i * 3] += windX * gust * 3 * dt;
      this.pp[i * 3] += this.pv[i * 3] * dt; this.pp[i * 3 + 1] += this.pv[i * 3 + 1] * dt; this.pp[i * 3 + 2] += this.pv[i * 3 + 2] * dt;
      if (this.pl[i] <= 0) this.pp[i * 3 + 1] = -1e5;
    }
    this.spray.geometry.attributes.position.needsUpdate = true;
  }
}
