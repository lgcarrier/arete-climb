// Snow / ice / rock shading, alpine sky and aerial perspective.
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(0.78, 0.44, -0.5).normalize();

export const shared = {
  uSunDir: { value: SUN_DIR },
  uSunCol: { value: new THREE.Vector3(1.0, 0.96, 0.9) },
  uHazeCol: { value: new THREE.Vector3(0.42, 0.58, 0.9) },
  uHazeSun: { value: new THREE.Vector3(1.35, 1.18, 0.96) },
  uHazeA: { value: 5.5e-5 },
  uHazeB: { value: 3.2e-4 },
  uTime: { value: 0 },
};

export const NOISE_GLSL = /* glsl */`
float hash13(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
vec3 hash33(vec3 p){ return vec3(hash13(p), hash13(p+19.19), hash13(p+47.31)); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
// value noise with analytic derivatives (iq)
vec4 noised(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x);
  vec3 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  vec3 du = 30.0*f*f*(f*(f-2.0)+1.0);
  float a = hash13(i), b = hash13(i+vec3(1,0,0)), c = hash13(i+vec3(0,1,0)), d = hash13(i+vec3(1,1,0));
  float e = hash13(i+vec3(0,0,1)), f1 = hash13(i+vec3(1,0,1)), g = hash13(i+vec3(0,1,1)), h = hash13(i+vec3(1,1,1));
  float k0=a, k1=b-a, k2=c-a, k3=e-a, k4=a-b-c+d, k5=a-c-e+g, k6=a-b-e+f1, k7=-a+b+c-d+e-f1-g+h;
  return vec4(k0+k1*u.x+k2*u.y+k3*u.z+k4*u.x*u.y+k5*u.y*u.z+k6*u.z*u.x+k7*u.x*u.y*u.z,
    du*vec3(k1+k4*u.y+k6*u.z+k7*u.y*u.z, k2+k5*u.z+k4*u.x+k7*u.z*u.x, k3+k6*u.x+k5*u.y+k7*u.x*u.y));
}
vec4 fbmd(vec3 p, int oct){
  float a = 0.5, f = 1.0; vec4 s = vec4(0.0);
  for (int i = 0; i < 6; i++){ if (i >= oct) break; vec4 n = noised(p*f); s.x += a*n.x; s.yzw += a*f*n.yzw; a *= 0.5; f *= 2.03; }
  return s;
}
float vnoise2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y); }
float fbm2d(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vnoise2(p); p=p*2.03+vec2(1.7,9.2); a*=0.5;} return s; }
`;

const HAZE_GLSL = /* glsl */`
vec3 applyHaze(vec3 col, vec3 P){
  vec3 rd = P - cameraPosition; float dd = length(rd); rd /= max(dd, 1e-3);
  float k = rd.y * uHazeB;
  float term = abs(k) < 1e-6 ? dd : (1.0 - exp(-dd*k)) / k;
  float amt = 1.0 - exp(-uHazeA * exp(-cameraPosition.y*uHazeB) * term);
  float sd = max(dot(rd, uSunDir), 0.0);
  vec3 hc = mix(uHazeCol, uHazeSun, pow(sd, 6.0)*0.85);
  // Rayleigh-ish: blue scatters in first, so distant dark rock turns blue before it turns pale
  vec3 ext = exp(-vec3(0.55, 0.78, 1.0) * uHazeA * 3.2 * term);
  vec3 tinted = col * mix(vec3(1.0), ext, 0.6) + hc * (1.0 - ext) * 0.35;
  return mix(tinted, hc, amt);
}
`;

const HEAD = /* glsl */`
varying vec3 vWPos; varying vec3 vWNorm;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHazeCol; uniform vec3 uHazeSun;
uniform float uHazeA; uniform float uHazeB; uniform float uTime; uniform float uDetail;
` + NOISE_GLSL + HAZE_GLSL;

const SURFACE = /* glsl */`
  vec3 P = vWPos; vec3 Ng = normalize(vWNorm);
  float dist = length(P - cameraPosition);
  float fineF = (1.0 - smoothstep(14.0, 60.0, dist)) * uDetail;
  float midF = 1.0 - smoothstep(80.0, 900.0, dist);
  vec4 m1 = fbmd(P*0.045, 4);
  float ny = Ng.y;
  float snow = smoothstep(0.4, 0.62, ny + (m1.x - 0.5)*0.62);
  vec4 r1 = fbmd(P*vec3(0.12, 0.32, 0.12), 3);
  float aa = 1.0 - smoothstep(60.0, 400.0, dist);
  float strata = mix(0.5, fbmd(vec3(P.x*0.07, P.y*0.45 + r1.x*2.5, P.z*0.07), 2).x, aa);
  float ledge = smoothstep(0.52, 0.7, strata*0.6 + r1.x*0.5) * smoothstep(0.22, 0.45, ny + (m1.x - 0.5)*0.3);
  snow = max(snow, ledge * mix(0.35, 0.9, midF));
  // far terrain: large-scale bump + slope/altitude snowline on the peak ring
  vec4 fb = vec4(0.0);
  if (midF < 1.0) { fb = fbmd(P*0.006, 3); fb.yzw *= 0.006*70.0*(1.0 - midF); }
  float nyF = normalize(Ng - (fb.yzw - Ng*dot(fb.yzw, Ng))).y;
  snow = mix(snow, smoothstep(0.66, 0.8, nyF + (fb.x - 0.5)*0.35) * smoothstep(-1400.0, -700.0, P.y + fb.x*300.0), 1.0 - midF);
  float glacier = 1.0 - smoothstep(-1260.0, -1100.0, P.y);
  vec3 rockA = vec3(0.04, 0.041, 0.046), rockB = vec3(0.115, 0.108, 0.1), rust = vec3(0.10, 0.062, 0.04);
  vec3 rock = mix(rockA, rockB, clamp(strata*0.65 + r1.x*0.45, 0.0, 1.0));
  rock = mix(rock, rust, smoothstep(0.62, 0.9, m1.x)*0.4);
  vec3 snowC = vec3(0.84, 0.875, 0.93);
  if (glacier > 0.0) {
    float streak = fbmd(P*vec3(0.004, 0.0, 0.0011), 3).x;
    snowC = mix(snowC, vec3(0.52, 0.68, 0.84), glacier * smoothstep(0.42, 0.7, streak) * 0.65);
    snowC = mix(snowC, vec3(0.30, 0.34, 0.38), glacier * smoothstep(0.62, 0.66, fbmd(P*vec3(0.02,0.0,0.004),2).x) * 0.5); // moraine stripes
    snow = max(snow, glacier * 0.9);
  }
  vec3 alb = mix(rock, snowC, snow);
  // ---- micro normals ----
  vec3 gRock = r1.yzw*vec3(0.12,0.32,0.12)*1.2 * midF + fb.yzw;
  vec3 gSnow = m1.yzw*0.045*1.4 * midF + fb.yzw*0.4;
  if (midF > 0.0) { vec4 rb = fbmd(P*0.55, 3); gRock += rb.yzw*0.55*0.55*midF; }
  if (fineF > 0.0) {
    vec4 sb = fbmd(P*vec3(2.4, 2.0, 0.9), 3);   // wind-packed ripples
    vec4 sf = fbmd(P*11.0, 2);                   // grain
    gSnow += (sb.yzw*vec3(2.4,2.0,0.9)*0.028 + sf.yzw*11.0*0.0035) * fineF;
    vec4 rf = fbmd(P*3.2, 2); gRock += rf.yzw*3.2*0.07*fineF;
  }
  vec3 grad = mix(gRock, gSnow, snow);
  grad -= Ng * dot(grad, Ng);
  vec3 tNw = normalize(Ng - grad);
  // ---- sun-glint ice crystals ----
  vec3 V = normalize(cameraPosition - P);
  vec3 tEmit = vec3(0.0);
  if (dist < 34.0 && snow > 0.5) {
    vec3 q = P*26.0; vec3 cell = floor(q);
    float h = hash13(cell);
    if (h > 0.9) {
      vec3 jn = normalize(tNw + (hash33(cell) - 0.5)*1.7);
      float g = pow(max(dot(reflect(-uSunDir, jn), V), 0.0), 90.0);
      float dm = smoothstep(0.32, 0.0, length(fract(q) - 0.5));
      tEmit += uSunCol * g * dm * 40.0 * (1.0 - dist/34.0) * smoothstep(0.0, 0.25, dot(Ng, uSunDir)) * snow;
    }
  }
  // cool subsurface glow of snow away from the sun
  tEmit += snow * vec3(0.006, 0.017, 0.042) * (1.0 - clamp(dot(tNw, uSunDir), 0.0, 1.0));
  float tRough = mix(0.93, 0.66, snow);
  diffuseColor.rgb *= alb;
`;

export function makeTerrainMaterial(detail = 1) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 1.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uDetail: { value: detail } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNorm;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n vWPos = (modelMatrix*vec4(transformed,1.0)).xyz; vWNorm = normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix*vec4(tNw,0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += tEmit;')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos);');
  };
  m.customProgramCacheKey = () => 'arete-terrain-' + detail;
  return m;
}

// generic haze for props (wands, cross) so they sit in the same air
export function hazeProp(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos2;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n vWPos2 = (modelMatrix*vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos2; uniform vec3 uSunDir; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uHazeA; uniform float uHazeB;\n' + HAZE_GLSL)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos2);');
  };
  return m;
}

export function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: /* glsl */`varying vec3 vDir;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix*viewMatrix*wp; gl_Position.z = gl_Position.w*0.99999; }`,
    fragmentShader: /* glsl */`varying vec3 vDir;
      uniform vec3 uSunDir; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uTime;
      ${NOISE_GLSL}
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 zen = vec3(0.028, 0.105, 0.40);
        vec3 hor = uHazeCol*1.08;
        vec3 col = mix(hor, zen, pow(clamp(y, 0.0, 1.0), 0.45));
        if (y < 0.0) col = mix(hor, uHazeCol*0.72, smoothstep(0.0, -0.35, y));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uHazeSun*(pow(sd, 5.0)*0.22 + pow(sd, 60.0)*0.9 + pow(sd, 900.0)*7.0);
        col += vec3(1.0, 0.97, 0.9)*smoothstep(0.99952, 0.99972, sd)*90.0;
        if (y > 0.0) {
          vec2 p = d.xz/(y + 0.1)*0.9 + vec2(uTime*0.004, uTime*0.001);
          float c = fbm2d(vec2(p.x*0.55 + p.y*0.35, p.y*3.4 - p.x*0.4)*1.3);
          c = smoothstep(0.5, 0.82, c)*smoothstep(0.02, 0.22, y)*(1.0 - smoothstep(0.6, 0.95, y));
          vec3 cc = vec3(1.0, 1.03, 1.1)*1.45 + uHazeSun*pow(sd, 8.0)*2.5;
          col = mix(col, cc, c*0.5);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
