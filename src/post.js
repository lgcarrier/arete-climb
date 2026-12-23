// Folded post: HDR scene -> quarter-res bright pass + 2-level blur -> one composite pass
// (bloom + edge frost + slip vignette + ACES filmic + sRGB + dither).
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Post {
  constructor(renderer, tier) {
    this.r = renderer; this.tier = tier;
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: tier.msaa });
    this.a = new THREE.WebGLRenderTarget(4, 4, opt); this.b = new THREE.WebGLRenderTarget(4, 4, opt);
    this.c = new THREE.WebGLRenderTarget(4, 4, opt); this.d = new THREE.WebGLRenderTarget(4, 4, opt);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.bright = new THREE.ShaderMaterial({ vertexShader: VS, uniforms: { t: { value: null }, th: { value: 1.25 } }, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; uniform float th; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; c = min(c, vec3(60.0)); float l = max(c.r, max(c.g, c.b)); if (!(l < 1e5)) c = vec3(0.0); float k = max(l - th, 0.0) / max(l, 1e-4); gl_FragColor = vec4(c * k, 1.0); }' });
    this.blur = new THREE.ShaderMaterial({ vertexShader: VS, uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 s = texture2D(t, vUv).rgb*0.2270270; s += (texture2D(t, vUv+dir*1.3846).rgb + texture2D(t, vUv-dir*1.3846).rgb)*0.3162162; s += (texture2D(t, vUv+dir*3.2307).rgb + texture2D(t, vUv-dir*3.2307).rgb)*0.0702702; gl_FragColor = vec4(s, 1.0); }' });
    this.final = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: null }, tB1: { value: null }, tB2: { value: null }, uBloom: { value: 0.11 }, uExposure: { value: 0.74 }, uFrost: { value: 0 }, uSlip: { value: 0 }, uFade: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uRaw: { value: 0 } },
      fragmentShader: /* glsl */`
        uniform sampler2D tScene, tB1, tB2; uniform float uBloom, uExposure, uFrost, uSlip, uFade, uTime, uAspect, uRaw; varying vec2 vUv;
        vec3 RRTAndODTFit(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
        vec3 aces(vec3 c){
          const mat3 I = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
          const mat3 O = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602));
          c = I*c; c = RRTAndODTFit(c); c = O*c; return clamp(c, 0.0, 1.0); }
        float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        vec3 srgb(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
        void main(){
          vec2 q = vUv - 0.5; q.x *= uAspect; float r = length(q);
          vec2 uv = vUv;
          vec3 c = texture2D(tScene, uv).rgb;
          if (!(c.r + c.g + c.b < 1e5)) c = vec3(0.0);
          c += (texture2D(tB1, uv).rgb*0.6 + texture2D(tB2, uv).rgb*1.0) * uBloom;
          // edge frost: crystalline noise creeping in from the corners during gusts / slips
          float fr = vn(vUv*vec2(uAspect,1.0)*38.0)*0.5 + vn(vUv*vec2(uAspect,1.0)*110.0)*0.35 + vn(vUv*7.0)*0.6;
          float edge = smoothstep(0.55, 1.05, r + fr*0.25 - 0.1) * uFrost;
          c = mix(c, vec3(0.7, 0.82, 1.0)*1.05, edge*edge*0.75);
          c *= uExposure / 0.6;
          c = aces(c);
          float vig = 1.0 - (0.22 + uSlip*0.5)*smoothstep(0.35, 1.05, r);
          c *= vig;
          c = mix(c, vec3(1.0), uFade);
          if (uRaw > 0.5) c = clamp(texture2D(tScene, uv).rgb, 0.0, 1.0);
          c = srgb(c);
          c += (h(gl_FragCoord.xy + fract(uTime)*91.0) - 0.5)/255.0;
          gl_FragColor = vec4(c, 1.0);
        }` });
  }
  setSize(w, h, dpr) {
    const W = Math.max(2, Math.floor(w * dpr)), H = Math.max(2, Math.floor(h * dpr));
    this.scene.setSize(W, H);
    const q = Math.max(2, W >> 2), qh = Math.max(2, H >> 2);
    this.a.setSize(q, qh); this.b.setSize(q, qh);
    this.c.setSize(Math.max(2, q >> 1), Math.max(2, qh >> 1)); this.d.setSize(Math.max(2, q >> 1), Math.max(2, qh >> 1));
    this.final.uniforms.uAspect.value = w / h;
  }
  _pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.qs, this.cam); }
  render(scene, camera, t) {
    const r = this.r;
    r.setRenderTarget(this.scene); r.render(scene, camera);
    this.bright.uniforms.t.value = this.scene.texture; this._pass(this.bright, this.a);
    const bl = this.blur.uniforms;
    bl.t.value = this.a.texture; bl.dir.value.set(1 / this.a.width, 0); this._pass(this.blur, this.b);
    bl.t.value = this.b.texture; bl.dir.value.set(0, 1 / this.a.height); this._pass(this.blur, this.a);
    bl.t.value = this.a.texture; bl.dir.value.set(1.5 / this.c.width, 0); this._pass(this.blur, this.c);
    bl.t.value = this.c.texture; bl.dir.value.set(0, 1.5 / this.c.height); this._pass(this.blur, this.d);
    const f = this.final.uniforms;
    f.tScene.value = this.scene.texture; f.tB1.value = this.a.texture; f.tB2.value = this.d.texture; f.uTime.value = t;
    this._pass(this.final, null);
  }
}
