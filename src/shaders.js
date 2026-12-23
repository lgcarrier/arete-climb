// Snow / ice / rock shading (photo-derived PBR + steep parallax occlusion with sun self-shadowing),
// photographic panorama sky and aerial perspective.
import * as THREE from 'three';

// low golden sun from behind-right of the climb direction (-Z), ~24 deg elevation: it rakes the right flank,
// throws the climber's own shadow forward onto the crest, and lets the needle behind us shade the ridge ahead.
export const SUN_DIR = new THREE.Vector3(0.42, 0.40, 0.81).normalize();

export const shared = {
  uSunDir: { value: SUN_DIR },
  uSunCol: { value: new THREE.Vector3(1.0, 0.87, 0.70) },
  uHazeCol: { value: new THREE.Vector3(0.36, 0.52, 0.86) },
  uHazeSun: { value: new THREE.Vector3(1.3, 1.1, 0.85) },
  uHazeA: { value: 4.2e-5 },
  uHazeB: { value: 3.2e-4 },
  uTime: { value: 0 },
  uPano: { value: null },
  uPanoH: { value: new THREE.Vector4(0.45, 0.47, 0.44, 0.51) },
  uPanoGain: { value: 1.0 },
  uSnowAlb: { value: null }, uSnowORH: { value: null },
  uGranAlb: { value: null }, uGranNor: { value: null },
  uTile: { value: 1.25 },
  uDbg: { value: 0 },
  uPom: { value: 1 },
  // mountain shadow: two sun-space height cascades rendered once from the peaks + flanks + valley
  uMtnTex: { value: null }, // atlas: left half = near cascade, right half = far cascade
  uMtnMat0: { value: new THREE.Matrix4() }, uMtnMat1: { value: new THREE.Matrix4() },
  uMtnP: { value: new THREE.Vector4(0, 0.5, 7, 0) }, // x on, y texel0 (m), z texel1 (m)
  uStorm: { value: 0.55 },  // blowing-snow air (0..1.3), follows the gusts
  uSelfLit: { value: 1 },   // is the climber himself in the needle's shadow (first-person body)
};

// Sun-space height maps: stored value = (dot(P, sun) + 20000) / 40000, 0 = nothing.
export const MTN_GLSL = /* glsl */`
uniform sampler2D uMtnTex; uniform mat4 uMtnMat0, uMtnMat1; uniform vec4 uMtnP;
float mtnPCF(vec2 uv, int k, float dN){
  ivec2 ts = textureSize(uMtnTex, 0); int N = ts.y; ivec2 lo = ivec2(k*N, 0), hi = ivec2(k*N + N - 1, N - 1);
  vec2 st = uv*float(N) - 0.5; vec2 fl = floor(st); vec2 f = st - fl;
  ivec2 b = ivec2(fl) - 1 + lo; float acc = 0.0;
  for (int y = 0; y < 4; y++){ float wy = y == 0 ? 1.0 - f.y : (y == 3 ? f.y : 1.0);
    for (int x = 0; x < 4; x++){ float wx = x == 0 ? 1.0 - f.x : (x == 3 ? f.x : 1.0);
      float o = texelFetch(uMtnTex, clamp(b + ivec2(x, y), lo, hi), 0).r;
      acc += wx*wy*step(o, dN); } }
  return acc/9.0;
}
float mtnShadow(vec3 P, float NdL){
  if (uMtnP.x < 0.5) return 1.0;
  float dN = (dot(P, uSunDir) + 20000.0)/40000.0;
  float nl = clamp(NdL, 0.06, 1.0);
  float tanA = min(sqrt(1.0 - nl*nl)/nl, 8.0);
  vec4 c = uMtnMat0*vec4(P, 1.0);
  if (abs(c.x) < 0.97 && abs(c.y) < 0.97) return mtnPCF(c.xy*0.5 + 0.5, 0, dN + (0.9 + uMtnP.y*1.6*tanA)/40000.0);
  c = uMtnMat1*vec4(P, 1.0);
  if (abs(c.x) < 0.995 && abs(c.y) < 0.995) return mtnPCF(c.xy*0.5 + 0.5, 1, dN + (5.0 + uMtnP.z*1.6*tanA)/40000.0);
  return 1.0;
}
`;

// Load every photographic map; resolves when all are on the GPU-ready side.
export function loadTextures(renderer) {
  const L = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const get = (url, srgb, repeat = true) => new Promise((res) => L.load(url, (t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; }
    else { t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso; }
    res(t);
  }, undefined, () => res(null)));
  return Promise.all([
    get('./assets/pano.jpg', true, false), get('./assets/snow_albedo.jpg', true), get('./assets/snow_orh.jpg', false),
    get('./assets/granite_albedo.jpg', true), get('./assets/granite_normal.jpg', false),
  ]).then(([pano, sa, so, ga, gn]) => {
    shared.uPano.value = pano; shared.uSnowAlb.value = sa; shared.uSnowORH.value = so; shared.uGranAlb.value = ga; shared.uGranNor.value = gn;
  });
}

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
// footprint-filtered fbm: octaves finer than ~2 pixels fade to their mean (kills far-peak speckle)
vec4 fbmdA(vec3 p, int oct, float pwS){
  float a = 0.5, f = 1.0; vec4 s = vec4(0.0);
  for (int i = 0; i < 6; i++){ if (i >= oct) break; float w = 1.0 - smoothstep(0.22, 0.55, f*pwS); if (w <= 0.0) { s.x += a*0.5; } else { vec4 n = noised(p*f); s.x += a*mix(0.5, n.x, w); s.yzw += a*f*n.yzw*w; } a *= 0.5; f *= 2.03; }
  return s;
}
float vnoise2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y); }
float fbm2d(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vnoise2(p); p=p*2.03+vec2(1.7,9.2); a*=0.5;} return s; }
`;


// 4 photographic panels (front/right/back/left of the climb), rectilinear, cross-faded at the seams.
export const PANO_GLSL = /* glsl */`
uniform sampler2D uPano; uniform vec4 uPanoH; uniform float uPanoGain;
vec4 panoSample(vec3 d){
  float yaw = atan(d.x, -d.z);
  float cel = sqrt(max(1.0 - d.y*d.y, 1e-4));
  vec3 acc = vec3(0.0); float wsum = 0.0, asum = 0.0;
  for (int k = 0; k < 4; k++){
    float a = yaw - float(k)*1.5707963; a = mod(a + 3.14159265, 6.2831853) - 3.14159265;
    float w = smoothstep(0.90, 0.68, abs(a));
    if (w <= 0.0) continue;
    float x = sin(a)*cel, z = max(cos(a)*cel, 0.05);
    const float TH = 1.19175;
    float u = 0.5 + (x/z)/(2.0*TH);
    float hz = k == 0 ? uPanoH.x : k == 1 ? uPanoH.y : k == 2 ? uPanoH.z : uPanoH.w;
    float r = hz - ((d.y/z) + 0.035)/(2.0*TH)*(16.0/9.0)*0.8;
    if (k == 1) u = 1.0 - u;
    float col = float(k - (k/2)*2), row = float(k/2);
    vec2 uv = vec2((col + clamp(u, 0.002, 0.998))*0.5, 1.0 - (row + clamp(r, 0.002, 0.998))*0.5);
    float al = smoothstep(0.02, 0.2, r);
    acc += textureLod(uPano, uv, 0.0).rgb * w; wsum += w; asum += al * w;
  }
  return vec4(acc/max(wsum, 1e-4)*uPanoGain, asum/max(wsum, 1e-4));
}
vec3 skyCol(vec3 d){
  float y = d.y;
  vec3 zen = vec3(0.02, 0.085, 0.36);
  vec3 hor = uHazeCol*1.0;
  vec3 col = mix(hor, zen, pow(clamp(y, 0.0, 1.0), 0.42));
  if (y < 0.0) col = mix(hor, uHazeCol*0.62, smoothstep(0.0, -0.35, y));
  vec4 pn = panoSample(d);
  col = mix(col, pn.rgb, pn.a);
  float sd = max(dot(d, uSunDir), 0.0);
  col += uHazeSun*(pow(sd, 6.0)*0.12 + pow(sd, 60.0)*0.6 + pow(sd, 900.0)*6.0);
  return col;
}
`;

const HAZE_GLSL = /* glsl */`
uniform float uStorm;
vec3 applyHaze(vec3 col, vec3 P){
  vec3 rd = P - cameraPosition; float dd = length(rd); rd /= max(dd, 1e-3);
  float k = rd.y * uHazeB;
  float term = abs(k) < 1e-6 ? dd : (1.0 - exp(-dd*k)) / k;
  float amt = 1.0 - exp(-uHazeA * exp(-cameraPosition.y*uHazeB) * term);
  float sd = max(dot(rd, uSunDir), 0.0);
  vec3 hc = mix(uHazeCol, uHazeSun, pow(sd, 6.0)*0.7);
  vec3 ext = exp(-vec3(0.55, 0.78, 1.0) * uHazeA * 3.2 * term);
  vec3 tinted = col * mix(vec3(1.0), ext, 0.6) + hc * (1.0 - ext) * 0.3;
  vec3 res = mix(tinted, hc, amt);
  // blowing-snow storm air: cold, faintly sunlit veil that thickens with distance and during gusts
  float st = uStorm * (1.0 - exp(-dd*0.0007)) * 0.07 + uStorm * (1.0 - exp(-dd*0.02)) * 0.05;
  vec3 sc = mix(vec3(0.60, 0.68, 0.80), uHazeSun*0.8, pow(sd, 4.0)*0.45);
  res = mix(res, sc, clamp(st, 0.0, 0.6));
  float far = smoothstep(3200.0, 7000.0, dd);
  if (far > 0.0) res = mix(res, skyCol(rd), far);
  return res;
}
`;

const HEAD = /* glsl */`
varying vec3 vWPos; varying vec3 vWNorm; varying float vAo;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHazeCol; uniform vec3 uHazeSun;
uniform float uHazeA; uniform float uHazeB; uniform float uTime; uniform float uDetail;
uniform sampler2D uSnowAlb, uSnowORH, uGranAlb, uGranNor; uniform float uTile; uniform float uDbg; uniform float uPom;
` + NOISE_GLSL + PANO_GLSL + HAZE_GLSL + MTN_GLSL + /* glsl */`
float snowH(vec2 uv, vec2 gx, vec2 gy){ return textureGrad(uSnowORH, uv, gx, gy).b; }
`;

const SURFACE = /* glsl */`
  vec3 P = vWPos; vec3 Ng = normalize(vWNorm);
  float dist = length(P - cameraPosition);
  vec3 V = (cameraPosition - P)/max(dist, 1e-4);
  float fineF = (1.0 - smoothstep(14.0, 60.0, dist)) * uDetail;
  float midF = 1.0 - smoothstep(80.0, 900.0, dist);
  float pwP = length(fwidth(P));
  vec4 m1 = fbmdA(P*0.045, 4, pwP*0.045);
  float ny = Ng.y;
  float snow = smoothstep(0.42, 0.62, ny + (m1.x - 0.5)*0.62);
  vec4 r1 = fbmdA(P*vec3(0.12, 0.32, 0.12), 3, pwP*0.32);
  float aa = 1.0 - smoothstep(60.0, 400.0, dist);
  float strata = mix(0.5, fbmd(vec3(P.x*0.07, P.y*0.45 + r1.x*2.5, P.z*0.07), 2).x, aa);
  float ledge = smoothstep(0.52, 0.7, strata*0.6 + r1.x*0.5) * smoothstep(0.22, 0.45, ny + (m1.x - 0.5)*0.3);
  snow = max(snow, ledge * mix(0.35, 0.9, midF));
#ifdef BAND
  snow = max(snow, smoothstep(-0.1, 0.2, ny + (m1.x - 0.5)*0.3)); // sculpted clods stay snow, even their steep faces
#endif
  vec4 fb = vec4(0.0);
  if (midF < 1.0) { fb = fbmdA(P*0.006, 4, pwP*0.006); fb.yzw *= 0.006*70.0*(1.0 - midF); }
  vec4 fr = vec4(0.0);
  if (midF < 1.0) { // distant granite faces: ridged gullies + strata that survive at kilometres
    fr = fbmdA(vec3(P.x*0.021, P.y*0.05, P.z*0.021), 5, pwP*0.05); fr.yzw *= vec3(0.021, 0.05, 0.021)*90.0*(1.0 - midF)*(1.0 - smoothstep(5000.0, 9000.0, dist));
    fb.yzw += fr.yzw;
  }
  float nyF = normalize(Ng - (fb.yzw - Ng*dot(fb.yzw, Ng))).y;
  snow = mix(snow, smoothstep(0.5, 0.66, nyF + (fb.x - 0.5)*0.3 + (fr.x - 0.5)*0.35) * smoothstep(-1400.0, -900.0, P.y + fb.x*300.0), 1.0 - midF);
  float glacier = 1.0 - smoothstep(-1260.0, -1100.0, P.y);
  vec3 rockA = vec3(0.035, 0.036, 0.042), rockB = vec3(0.10, 0.095, 0.09), rust = vec3(0.09, 0.058, 0.038);
  vec3 rock = mix(rockA, rockB, clamp(strata*0.65 + r1.x*0.45, 0.0, 1.0));
  rock = mix(rock, mix(vec3(0.07, 0.065, 0.062), vec3(0.17, 0.15, 0.13), fr.x), (1.0 - midF)*0.85); // sunlit granite far away
  rock = mix(rock, rust, smoothstep(0.62, 0.9, m1.x)*0.35);
  vec3 snowC = vec3(0.86, 0.89, 0.94);
  if (glacier > 0.0) {
    float streak = fbmd(P*vec3(0.004, 0.0, 0.0011), 3).x;
    snowC = mix(snowC, vec3(0.52, 0.68, 0.84), glacier * smoothstep(0.42, 0.7, streak) * 0.65);
    snowC = mix(snowC, vec3(0.30, 0.34, 0.38), glacier * smoothstep(0.62, 0.66, fbmd(P*vec3(0.02,0.0,0.004),2).x) * 0.5);
    snow = max(snow, glacier * 0.9);
  }
  // ---- procedural micro normals (mid / far) ----
  vec3 gRock = r1.yzw*vec3(0.12,0.32,0.12)*1.2 * midF + fb.yzw;
  vec3 gSnow = m1.yzw*0.045*1.4 * midF + fb.yzw*0.4;
  if (midF > 0.0) { vec4 rb = fbmd(P*0.55, 3); gRock += rb.yzw*0.55*0.55*midF; }
  float mSh = mtnShadow(P, dot(Ng, uSunDir));
  float tAo = vAo; float pShadow = 1.0; float tRough = mix(0.93, 0.7, snow);
  vec3 tNw;
#ifdef TEX
  // ---- photographic snow (planar XZ), steep POM + sun self-shadow near the camera ----
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - Ng*Ng.x);
  vec3 Bt = normalize(cross(T, Ng));
  vec2 uv0 = P.xz / uTile;
  vec2 gx = dFdx(uv0), gy = dFdy(uv0);
  vec2 uv = uv0; float hh = 1.0;
  float sDepth = 0.045 / uTile;
  float texF = 1.0 - smoothstep(40.0, 160.0, dist);
#ifdef POM
  float pomF = (1.0 - smoothstep(4.5, 12.0, dist)) * smoothstep(0.3, 0.7, snow) * uPom;
  if (pomF > 0.02) {
    vec3 Vt = vec3(dot(V, T), dot(V, Bt), dot(V, Ng));
    float nS = mix(30.0, 10.0, clamp(Vt.z, 0.0, 1.0));
    float lay = 1.0 / nS;
    vec2 duv = -Vt.xy / max(Vt.z, 0.18) * sDepth * pomF * lay;
    float lh = 1.0; float h = snowH(uv, gx, gy); vec2 puv = uv; float ph = h;
    for (int i = 0; i < 30; i++) { if (float(i) >= nS || lh <= h) break; puv = uv; ph = h; uv += duv; lh -= lay; h = snowH(uv, gx, gy); }
    float a1 = h - lh, b1 = ph - (lh + lay);
    float wgt = clamp(a1 / (a1 - b1 + 1e-5), 0.0, 1.0);
    uv = mix(uv, puv, wgt); hh = mix(lh, lh + lay, wgt);
    vec3 Lt = vec3(dot(uSunDir, T), dot(uSunDir, Bt), dot(uSunDir, Ng));
    if (Lt.z > 0.0) {
      float sh = 0.0;
      vec2 luv = Lt.xy / max(Lt.z, 0.1) * sDepth * pomF;
      for (int i = 1; i <= 10; i++) { float f = float(i)/10.0; float lhh = hh + (1.0 - hh)*f; float hs = snowH(uv + luv*(lhh - hh), gx, gy); sh = max(sh, (hs - lhh)*(1.0 - f*0.55)); }
      pShadow = 1.0 - clamp(sh*10.0, 0.0, 1.0)*pomF*0.92;
    }
  }
#endif
  vec4 orh = textureGrad(uSnowORH, uv, gx, gy);
  vec2 e = vec2(1.0/1024.0, 0.0);
  float hL = snowH(uv - e.xy, gx, gy), hR = snowH(uv + e.xy, gx, gy), hD = snowH(uv - e.yx, gx, gy), hU = snowH(uv + e.yx, gx, gy);
  float kk = 0.045 / (2.0*e.x*uTile) * 0.4;
  vec3 nT = vec3(-(hR - hL)*kk, -(hU - hD)*kk, 1.0);
  // macro layer (rotated, 3.7x) breaks tiling
  vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * P.xz / (uTile*3.7);
  vec2 g2x = dFdx(uv2), g2y = dFdy(uv2);
  vec4 orh2 = textureGrad(uSnowORH, uv2, g2x, g2y);
  float m2L = textureGrad(uSnowORH, uv2 - e.xy, g2x, g2y).b, m2R = textureGrad(uSnowORH, uv2 + e.xy, g2x, g2y).b, m2D = textureGrad(uSnowORH, uv2 - e.yx, g2x, g2y).b, m2U = textureGrad(uSnowORH, uv2 + e.yx, g2x, g2y).b;
  vec2 g2 = vec2(m2R - m2L, m2U - m2D) * kk * 0.35;
  g2 = mat2(0.8, 0.6, -0.6, 0.8) * g2;
  nT.xy -= g2;
  nT.xy *= texF;
  vec3 nSnow = normalize(T*nT.x + Bt*nT.y + Ng*nT.z);
  vec3 sAlb = textureGrad(uSnowAlb, uv, gx, gy).rgb;
  sAlb *= mix(0.94, 1.04, orh2.b);
  snowC = mix(snowC, sAlb * vec3(1.0, 0.99, 0.985), texF);
  tAo *= mix(1.0, mix(1.0, orh.r, 0.6)*mix(0.9, 1.0, orh2.r), texF);
  // granite, triplanar
  vec3 bw = pow(abs(Ng), vec3(4.0)); bw /= dot(bw, vec3(1.0));
  float rs = 1.0/2.4;
  vec3 ga = texture(uGranAlb, P.zy*rs).rgb*bw.x + texture(uGranAlb, P.xz*rs).rgb*bw.y + texture(uGranAlb, P.xy*rs).rgb*bw.z;
  vec3 n1 = texture(uGranNor, P.zy*rs).xyz*2.0 - 1.0, n2 = texture(uGranNor, P.xz*rs).xyz*2.0 - 1.0, n3 = texture(uGranNor, P.xy*rs).xyz*2.0 - 1.0;
  vec3 gTex = vec3(0.0, n1.y, n1.x)*bw.x + vec3(n2.x, 0.0, n2.y)*bw.y + vec3(n3.x, n3.y, 0.0)*bw.z;
  rock = mix(rock, ga*vec3(0.34, 0.34, 0.36), texF*0.85);
  gRock = gRock*mix(1.0, 0.4, texF) - gTex*0.9*texF;
  vec3 gradR = gRock - Ng*dot(gRock, Ng);
  vec3 nRock = normalize(Ng - gradR);
  if (fineF > 0.0) { vec4 sb = fbmd(P*vec3(2.4, 2.0, 0.9), 3); gSnow += sb.yzw*vec3(2.4,2.0,0.9)*0.02*fineF*(1.0 - texF); }
  vec3 gradS = gSnow - Ng*dot(gSnow, Ng);
  nSnow = normalize(nSnow - gradS);
  tNw = normalize(mix(nRock, nSnow, snow));
  // icy compacted trench: smoother (sheen), fresh clods rough
  tRough = mix(0.9, mix(0.82, orh.g, texF), snow);
#else
  if (fineF > 0.0) {
    vec4 sb = fbmd(P*vec3(2.4, 2.0, 0.9), 3); vec4 sf = fbmd(P*11.0, 2);
    gSnow += (sb.yzw*vec3(2.4,2.0,0.9)*0.028 + sf.yzw*11.0*0.0035) * fineF;
    vec4 rf = fbmd(P*3.2, 2); gRock += rf.yzw*3.2*0.07*fineF;
  }
  vec3 grad = mix(gRock, gSnow, snow);
  grad -= Ng * dot(grad, Ng);
  tNw = normalize(Ng - grad);
#endif
  vec3 alb = mix(rock, snowC, snow);
  // ---- sun-glint ice crystals ----
  vec3 tEmit = vec3(0.0);
  if (dist < 30.0 && snow > 0.5) {
    vec3 q = P*30.0; vec3 cell = floor(q);
    float h = hash13(cell);
    if (h > 0.88) {
      vec3 jn = normalize(tNw + (hash33(cell) - 0.5)*1.7);
      float g = pow(max(dot(reflect(-uSunDir, jn), V), 0.0), 120.0);
      float dm = smoothstep(0.3, 0.0, length(fract(q) - 0.5));
      tEmit += uSunCol * g * dm * 55.0 * (1.0 - dist/30.0) * smoothstep(0.0, 0.25, dot(tNw, uSunDir)) * snow * pShadow * mSh;
    }
  }
  // cool subsurface glow of snow in shade
  float shade = 1.0 - clamp(dot(tNw, uSunDir), 0.0, 1.0) * mSh;
  tEmit += snow * vec3(0.004, 0.012, 0.034) * shade * tAo;
  // cold slate-blue skylight filling the needle's shadow (keeps the relief readable, never black)
  tEmit += snow * vec3(0.010, 0.022, 0.052) * (1.0 - mSh) * (0.45 + 0.55*tAo) * (0.6 + 0.4*clamp(tNw.y, 0.0, 1.0));
  diffuseColor.rgb *= alb;
`;

export function makeTerrainMaterial(detail = 1, pom = false, band = false) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 1.0 });
  m.defines = {};
  if (detail) m.defines.TEX = '';
  if (pom) { m.defines.POM = ''; m.defines.BAND = ''; m.defines.USE_AAO = ''; }
  if (band) { m.defines.BAND = ''; m.defines.USE_AAO = ''; }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uDetail: { value: detail } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNorm; varying float vAo;\n#ifdef USE_AAO\nattribute float aAo;\n#endif')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n vWPos = (modelMatrix*vec4(transformed,1.0)).xyz; vWNorm = normalize(mat3(modelMatrix)*objectNormal);\n#ifdef USE_AAO\n vAo = aAo;\n#else\n vAo = 1.0;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix*vec4(tNw,0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += tEmit;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= pShadow*mSh; reflectedLight.directSpecular *= pShadow*mSh; vec3 aoT = tAo*mix(vec3(0.62, 0.76, 1.05), vec3(1.0), tAo*tAo); reflectedLight.indirectDiffuse *= aoT; reflectedLight.indirectSpecular *= aoT;')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos);\n if (uDbg > 0.5) { gl_FragColor.rgb = uDbg < 1.5 ? alb : uDbg < 2.5 ? tNw*0.5+0.5 : uDbg < 3.5 ? vec3(tAo) : uDbg < 4.5 ? vec3(pShadow) : uDbg < 5.5 ? vec3(mSh) : vec3(fract(vWPos.y*5.0)); }');
  };
  m.customProgramCacheKey = () => 'arete-terrain-' + detail + (pom ? 'p' : '') + (band ? 'b' : '');
  return m;
}

// generic haze for props (wands, cross) so they sit in the same air
export function hazeProp(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos2;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n vWPos2 = (modelMatrix*vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos2; uniform vec3 uSunDir; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uHazeA; uniform float uHazeB;\n' + PANO_GLSL + HAZE_GLSL + MTN_GLSL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n { float mS = mtnShadow(vWPos2, 0.7); reflectedLight.directDiffuse *= mS; reflectedLight.directSpecular *= mS; }')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos2);');
  };
  return m;
}

// first-person body: the whole climber sits in (or out of) the needle's shadow; uSelfLit is evaluated on the CPU
export function selfLit(m) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uSelfLit = shared.uSelfLit;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSelfLit;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= uSelfLit; reflectedLight.directSpecular *= uSelfLit; reflectedLight.indirectDiffuse *= mix(vec3(0.85, 0.92, 1.12), vec3(1.0), uSelfLit);');
  };
  m.customProgramCacheKey = () => 'selflit-' + m.type;
  return m;
}

// Renders the sun-space height cascades once. Occluders = every mesh on layer 2 (flank ribbons, valley, peaks).
export function bakeMountainShadow(renderer, scene, near, far) {
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uSun: { value: SUN_DIR } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: 'uniform vec3 uSun; varying vec3 vW; void main(){ gl_FragColor = vec4((dot(vW, uSun) + 20000.0)/40000.0, 0.0, 0.0, 1.0); }' });
  const prevOverride = scene.overrideMaterial, prevBg = scene.background, prevAuto = renderer.shadowMap.autoUpdate, prevTarget = renderer.getRenderTarget();
  const prevClear = new THREE.Color(); renderer.getClearColor(prevClear); const prevAlpha = renderer.getClearAlpha();
  scene.overrideMaterial = mat; scene.background = null; renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 0);
  const N = near.size;
  const rt = new THREE.WebGLRenderTarget(N * 2, N, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
  const prevAutoClear = renderer.autoClear; renderer.autoClear = false;
  renderer.setRenderTarget(rt); renderer.clear(true, true, false);
  [near, far].forEach((c, k) => {
    const cam = new THREE.OrthographicCamera(-c.half, c.half, c.half, -c.half, 1, 40000);
    cam.position.copy(c.center).addScaledVector(SUN_DIR, 20000); cam.up.set(0, 1, 0); cam.lookAt(c.center);
    cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    cam.layers.set(2);
    rt.viewport.set(k * N, 0, N, N); rt.scissor.set(k * N, 0, N, N); rt.scissorTest = true;
    renderer.setRenderTarget(rt); renderer.render(scene, cam);
    shared['uMtnMat' + k].value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  });
  rt.viewport.set(0, 0, N * 2, N); rt.scissor.set(0, 0, N * 2, N); rt.scissorTest = false;
  renderer.autoClear = prevAutoClear;
  shared.uMtnTex.value = rt.texture;
  const out = rt;
  shared.uMtnP.value.set(1, (near.half * 2) / N, (far.half * 2) / N, 0);
  scene.overrideMaterial = prevOverride; scene.background = prevBg; renderer.shadowMap.autoUpdate = prevAuto; renderer.shadowMap.needsUpdate = true;
  renderer.setClearColor(prevClear, prevAlpha); renderer.setRenderTarget(prevTarget);
  mat.dispose();
  return out;
}

export function makeSkyMaterial(withPano = true) {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    defines: withPano ? {} : { NO_PANO: '' },
    vertexShader: /* glsl */`varying vec3 vDir;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix*viewMatrix*wp; gl_Position.z = gl_Position.w*0.99999; }`,
    fragmentShader: /* glsl */`varying vec3 vDir;
      uniform vec3 uSunDir; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uTime;
      ${NOISE_GLSL}
      ${PANO_GLSL}
      void main(){
        vec3 d = normalize(vDir);
#ifdef NO_PANO
        float y = d.y;
        vec3 col = mix(vec3(0.42, 0.52, 0.72), vec3(0.12, 0.19, 0.38), pow(clamp(y, 0.0, 1.0), 0.5));
        if (y < 0.0) col = mix(vec3(0.42, 0.52, 0.72), vec3(0.40, 0.45, 0.55), smoothstep(0.0, -0.2, y));
        col += uHazeSun*pow(max(dot(d, uSunDir), 0.0), 8.0)*0.4;
#else
        vec3 col = skyCol(d);
        float sd = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.95, 0.85)*smoothstep(0.99952, 0.99972, sd)*90.0;
        if (d.y > 0.12) {
          vec2 p = d.xz/(d.y + 0.1)*0.9 + vec2(uTime*0.004, uTime*0.001);
          float c = fbm2d(vec2(p.x*0.55 + p.y*0.35, p.y*3.4 - p.x*0.4)*1.3);
          c = smoothstep(0.55, 0.85, c)*smoothstep(0.12, 0.3, d.y)*(1.0 - smoothstep(0.6, 0.95, d.y));
          col = mix(col, vec3(1.0, 1.02, 1.08)*1.2 + uHazeSun*pow(sd, 8.0)*2.0, c*0.35);
        }
#endif
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
