// Snow / ice / rock shading (photo-derived PBR + steep parallax occlusion with sun self-shadowing),
// photographic panorama sky and aerial perspective.
import * as THREE from 'three';
import { FORKS } from './course.js';

// Morning sun from behind the right shoulder. World space is Y up, -Z uphill.
export const SUN_DIR = new THREE.Vector3(0.86, 0.58, 0.42).normalize();

export const shared = {
  uSunDir: { value: SUN_DIR },
  uSunCol: { value: new THREE.Vector3(1.0, 0.91, 0.77) },
  uHazeCol: { value: new THREE.Vector3(0.265, 0.35, 0.49) },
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
  uRush: { value: 0 },
  uForks: { value: FORKS.map(f => new THREE.Vector3(f.start, f.end, f.shelter)) },
  uCirque: { value: null },
  uSelfLit: { value: 1 },
  uSpike: { value: new THREE.Vector4() },
  uFeet: { value: [new THREE.Vector3(), new THREE.Vector3()] },
};

// Load every photographic map; resolves when all are on the GPU-ready side.
export function loadTextures(renderer) {
  const L = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const get = (url, srgb, repeat = true) => new Promise((res, reject) => L.load(url, (t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; }
    else { t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso; }
    res(t);
  }, undefined, () => reject(new Error("Missing terrain map " + url))));
  return Promise.all([
    get('./assets/pano.jpg', true, false), get('./assets/snow_albedo.jpg', true), get('./assets/snow_orh.jpg', false),
    get('./assets/granite_albedo.jpg', true), get('./assets/granite_normal.jpg', false), get('./assets/cirque.jpg', true, false),
  ]).then(([pano, sa, so, ga, gn, cirque]) => {
    shared.uCirque.value = cirque;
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
uniform sampler2D uPano, uCirque; uniform vec4 uPanoH; uniform float uPanoGain;
vec4 panoSample(vec3 d){
  float yaw = atan(d.x, -d.z);
  float cel = sqrt(max(1.0 - d.y*d.y, 1e-4));
  vec3 acc = vec3(0.0); float wsum = 0.0, asum = 0.0;
  for (int k = 0; k < 4; k++){
    float a = yaw - float(k)*1.5707963; a = mod(a + 3.14159265, 6.2831853) - 3.14159265;
    float w = 1.0 - smoothstep(0.68, 0.90, abs(a));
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
  float az = atan(d.x, -d.z);
  float el = asin(clamp(y, -1.0, 1.0));
  vec3 sky = mix(vec3(0.235,0.32,0.44), vec3(0.043,0.081,0.17), smoothstep(0.08,1.3,el));
  vec4 pn = panoSample(d);
  vec3 col = mix(sky, mix(vec3(dot(pn.rgb,vec3(0.21,0.72,0.07))),pn.rgb,0.67),pn.a);
  // The near massif spans the uphill sector. Offset the line of sight as
  // the climber gains height. The original four panels wrap around behind it.
  float angle = abs(az);
  col = mix(col,sky,smoothstep(0.12,0.38,el));
  // Valley haze instead of a second horizon under the glacier.
  vec3 mist = vec3(0.124,0.169,0.24);
  col = mix(mist,col,smoothstep(-0.46,-0.26,el));
  if (angle < 1.87) {
    float edge = max(0.0,angle-0.86);
    float u = 0.5 + az*0.505;
    float v = 0.344 + el*0.953 + cameraPosition.y*0.00028;
    // Cut the silhouette outside the central view without bending the
    // bedding planes. Slightly offset the secondary face across the divide.
    float skyline = 1.08 - 1.40*edge;
    if (edge > 0.0) {
      float n = fbm2d(vec2(az*13.0,1.9));
      skyline += ((n-0.5)*0.40+sin(az*17.0)*0.056)*smoothstep(0.0,0.17,edge);
    }
    float outer = 0.0;
    if (angle > 0.82) {
      float divide = 0.978 - max(v-0.54,0.0)*0.29 - 0.065*abs(v-0.45) + 0.048*(fbm2d(vec2(az*24.0,v*20.0))-0.5);
      outer = smoothstep(divide-0.003,divide+0.003,angle);
    }
    vec3 cirque = textureLod(uCirque, clamp(vec2(u,v),0.001,0.999),0.0).rgb;
    float h = v + outer*(0.08 + edge*0.22);
    // Stagger a second, more distant face across a rough fault.
    if (outer > 0.0) {
      vec2 second = vec2(0.5 + sign(az)*(0.44 - 0.39*edge),v+0.08+edge*0.22);
      cirque = mix(cirque,textureLod(uCirque,clamp(second,0.001,0.999),0.0).rgb,outer);
    }
    cirque = mix(vec3(dot(cirque,vec3(0.21,0.72,0.07))),cirque,0.76);
    float skyMask = smoothstep(0.042,0.113,cirque.b-cirque.r)*smoothstep(0.67,0.86,h);
    cirque = mix(cirque,mist,0.055+outer*(0.14+0.21*smoothstep(0.08,0.91,edge)));
    cirque = mix(cirque,sky,skyMask);
    float cover = (1.0-smoothstep(skyline-0.002,skyline+0.002,v))*(1.0-smoothstep(1.64,1.87,angle));
    cirque = mix(mist,cirque,smoothstep(-0.06,0.09,h));
    col = mix(col,cirque,cover*(1.0-smoothstep(0.97,1.0,h)));
  }
  float sd = max(dot(d, uSunDir), 0.0);
  col += uHazeSun*(pow(sd, 6.0)*0.12 + pow(sd, 60.0)*0.6 + pow(sd, 900.0)*6.0);
  return col;
}
`;

const HAZE_GLSL = /* glsl */`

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
  // Both levels of terrain detail meet in the blue shade at the foot of
  // the mountain. Sediment bands follow the direction of the ice flow.
  if (P.y < -805.0) {
    vec2 p = P.xz * vec2(0.007,0.0024);
    p.x += 0.35*sin(p.y*3.4)+0.11*fbm2d(p*4.0);
    float drift = fbm2d(p);
    float moraine = smoothstep(0.58,0.76,fbm2d(p*vec2(5.1,2.9)));
    vec3 ice = vec3(0.108,0.145,0.207)*(0.75 + 0.53*drift - 0.24*moraine);
    // Broken valley stratus obscures the transition to the distant panels.
    float cloud = fbm2d(P.xz*0.0034+vec2(0.8,4.3));
    float fog = smoothstep(0.24,0.76,cloud+0.46*(drift-0.5));
    ice = mix(ice,vec3(0.42,0.51,0.63)*(0.59+cloud*0.7),fog*0.61);
    res = mix(ice,res,smoothstep(-1160.0,-805.0,P.y));
  }
  float farMix = smoothstep(420.0, 1350.0, dd) * smoothstep(-0.49, -0.30, rd.y);
  if (farMix > 0.0) res = mix(res, skyCol(rd), farMix);
  return res;
}
`;

const HEAD = /* glsl */`
varying vec3 vWPos; varying vec3 vWNorm; varying float vAo, vTrack;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHazeCol; uniform vec3 uHazeSun;
uniform float uHazeA; uniform float uHazeB; uniform float uTime; uniform float uDetail;
uniform sampler2D uSnowAlb, uSnowORH, uGranAlb, uGranNor; uniform float uTile; uniform float uDbg; uniform float uPom; uniform vec4 uSpike; uniform vec3 uFeet[2];
` + NOISE_GLSL + PANO_GLSL + HAZE_GLSL + /* glsl */`
float snowH(vec2 uv, vec2 gx, vec2 gy){ return textureGrad(uSnowORH, uv, gx, gy).b; }
#ifdef POM
varying vec4 vCourse;
uniform vec3 uForks[${FORKS.length}];
// Piecewise-linear stress field. A zero crossing kinks where the stress
// gradient changes, giving broken faults without a repeating cell outline.
float fault(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 corner = f.x > f.y ? vec2(1,0) : vec2(0,1);
  vec3 w = vec3(1.0-max(f.x,f.y), abs(f.x-f.y), min(f.x,f.y));
  vec3 h = vec3(hash12(i), hash12(i+corner), hash12(i+1.0));
  return (dot(w,h)-0.5) / max(0.18,length(h.yz-h.xy));
}
#endif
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
  if (vTrack < -0.001 && dist < 470.0) {
    float striation = fbmdA(vec3(P.x*0.79, P.y*0.17, P.z*0.52),4,pwP*0.79).x;
    snow = smoothstep(0.43,0.61,ny+(m1.x-0.5)*0.53+(striation-0.45)*0.56+ledge*0.18);
  }
  snow = mix(1.0, snow, clamp(-vTrack,0.0,1.0));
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
  vec3 rockA = vec3(0.035, 0.036, 0.042), rockB = vec3(0.10, 0.095, 0.09), rust = vec3(0.09, 0.058, 0.038);
  vec3 rock = mix(rockA, rockB, clamp(strata*0.65 + r1.x*0.45, 0.0, 1.0));
  rock = mix(rock, mix(vec3(0.07, 0.065, 0.062), vec3(0.17, 0.15, 0.13), fr.x), (1.0 - midF)*0.85); // sunlit granite far away
  rock = mix(rock, rust, smoothstep(0.62, 0.9, m1.x)*0.35);
  vec3 snowC = vec3(0.86, 0.89, 0.94);
  // ---- procedural micro normals (mid / far) ----
  vec3 gRock = r1.yzw*vec3(0.12,0.32,0.12)*1.2 * midF + fb.yzw;
  vec3 gSnow = m1.yzw*0.045*1.4 * midF + fb.yzw*0.4;
  if (midF > 0.0) { vec4 rb = fbmd(P*0.55, 3); gRock += rb.yzw*0.55*0.55*midF; }

  float tAo = vAo; float pShadow = 1.0; float tRough = mix(0.93, 0.7, snow);
  vec3 tNw, tEmit = vec3(0.0);
#ifdef TEX
  // ---- photographic snow (planar XZ), steep POM + sun self-shadow near the camera ----
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - Ng*Ng.x);
  vec3 Bt = normalize(cross(T, Ng));
  vec2 uv0 = P.xz / uTile;
  vec2 gx = dFdx(uv0), gy = dFdy(uv0);
  vec2 uv = uv0; float hh = 1.0;
  float sDepth = 0.016 / uTile;
  float texF = 1.0 - smoothstep(40.0, 160.0, dist);
#ifdef POM
  sDepth *= 1.0-0.8*vCourse.x;
  float pomF = (1.0 - smoothstep(4.5, 12.0, dist)) * smoothstep(0.3, 0.7, snow) * uPom;
  if (pomF > 0.02) {
    vec3 Vt = vec3(dot(V, T), dot(V, Bt), dot(V, Ng));
    float nS = mix(17.0, 6.0, clamp(Vt.z, 0.0, 1.0));
    float lay = 1.0 / nS;
    vec2 duv = -Vt.xy / max(Vt.z, 0.18) * sDepth * pomF * lay;
    float lh = 1.0; float h = snowH(uv, gx, gy); vec2 puv = uv; float ph = h;
    for (int i = 0; i < 17; i++) { if (float(i) >= nS || lh <= h) break; puv = uv; ph = h; uv += duv; lh -= lay; h = snowH(uv, gx, gy); }
    float a1 = h - lh, b1 = ph - (lh + lay);
    float wgt = clamp(a1 / (a1 - b1 + 1e-5), 0.0, 1.0);
    uv = mix(uv, puv, wgt); hh = mix(lh, lh + lay, wgt);
    vec3 Lt = vec3(dot(uSunDir, T), dot(uSunDir, Bt), dot(uSunDir, Ng));
    if (Lt.z > 0.0) {
      float sh = 0.0;
      vec2 luv = Lt.xy / max(Lt.z, 0.1) * sDepth * pomF;
      for (int i = 1; i <= 5; i++) { float f = float(i)/5.0; float lhh = hh + (1.0 - hh)*f; float hs = snowH(uv + luv*(lhh - hh), gx, gy); sh = max(sh, (hs - lhh)*(1.0 - f*0.55)); }
      pShadow = 1.0 - clamp(sh*10.0, 0.0, 1.0)*pomF*0.92;
    }
  }
#endif
  vec4 orh = textureGrad(uSnowORH, uv, gx, gy);
  vec2 e = vec2(1.0/1024.0, 0.0);
  float hL = snowH(uv - e.xy, gx, gy), hR = snowH(uv + e.xy, gx, gy), hD = snowH(uv - e.yx, gx, gy), hU = snowH(uv + e.yx, gx, gy);
  float kk = 0.021 / (2.0*e.x*uTile) * 0.4;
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
  snowC = mix(snowC, mix(sAlb,vec3(0.91,0.905,0.89),0.55), texF);
  tAo *= mix(1.0, mix(1.0, orh.r, 0.6)*mix(0.9, 1.0, orh2.r), texF);
  // granite, triplanar
  vec3 bw = pow(abs(Ng), vec3(4.0)); bw /= dot(bw, vec3(1.0));
  float rs = 1.0/2.4;
  vec3 ga = texture(uGranAlb, P.zy*rs).rgb*bw.x + texture(uGranAlb, P.xz*rs).rgb*bw.y + texture(uGranAlb, P.xy*rs).rgb*bw.z;
  vec3 n1 = texture(uGranNor, P.zy*rs).xyz*2.0 - 1.0, n2 = texture(uGranNor, P.xz*rs).xyz*2.0 - 1.0, n3 = texture(uGranNor, P.xy*rs).xyz*2.0 - 1.0;
  vec3 gTex = vec3(0.0, n1.y, n1.x)*bw.x + vec3(n2.x, 0.0, n2.y)*bw.y + vec3(n3.x, n3.y, 0.0)*bw.z;
  rock = mix(rock, ga*vec3(0.45, 0.43, 0.40), texF*0.87);
  gRock = gRock*mix(1.0, 0.4, texF) - gTex*0.9*texF;
#ifdef GRANITE
  float fracture = fbmdA(vec3(P.x*1.4,P.y*1.2,P.z*2.3),4,pwP*2.3).x;
  float frost = smoothstep(0.5,0.84,Ng.y + fracture*0.5 - 0.25);
  snow = frost;
  rock = ga*vec3(0.68,0.62,0.56)*(0.47 + 0.84*fracture);
  tAo *= 0.67 + 0.33*fracture;
#endif
#ifdef BAND
  // Fractured, steep faces beyond the snow apron. The low-resolution
  // slopes otherwise average to smooth granite at glancing angles.
  if (vTrack < -0.001 && dist < 600.0) {
    vec3 uvR = vec3(P.x*0.43,P.y*0.19,P.z*0.34);
    vec4 cleavage = fbmdA(uvR,4,pwP*0.38);
    float fissure = abs(cleavage.x-0.47);
    float strength = min(-vTrack,1.0)*(1.0-smoothstep(270.0,600.0,dist));
    float vein = smoothstep(0.015,0.10,fissure);
    rock *= mix(1.0, (0.29 + 0.96*vein)*(0.50+0.99*cleavage.x),strength);
    gRock += strength*cleavage.yzw*vec3(0.83,0.45,0.71)*sign(cleavage.x-0.47);
    snow = mix(snow,smoothstep(0.43,0.66,ny+0.65*(m1.x-0.5)+0.62*(cleavage.x-0.44)+0.14*(1.0-vein)),strength);
  }
#endif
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
#ifdef BAND
  // A polished blue-grey core under the scuffed white lip. Occlusion around
  // the spike and the boots stays local even inside a bigger cast shadow.
  float ice = clamp(vTrack * (1.16 - orh2.b*0.3),0.0,1.0);
  snowC *= mix(vec3(1.0),vec3(0.72,0.82,0.85),ice);
  tRough = mix(max(tRough,0.75),0.43+0.13*orh.g,ice);
  tAo = mix(tAo,1.0,0.15);
#ifdef POM
  if (dot(vCourse.rgb,vec3(1.0)) > 0.0) {
    // Soft, bright spindrift in the lee. The exposed boot track stays
    // slightly darker and more reflective than the churned snow beside it.
    vec2 face = P.xz + P.y*vec2(0.21,-0.43);
    float drift = vnoise2(face*vec2(3.7,8.1) + orh2.b);
    float s = -P.z, lat = 3.0*(vCourse.a-0.5), lee = 0.0;
    for (int i=0; i<${FORKS.length}; ++i) {
      vec3 f = uForks[i];
      lee += f.z*smoothstep(f.x-1.0,f.x+1.0,s)*(1.0-smoothstep(f.y-1.0,f.y+1.0,s));
    }
    float dust = smoothstep(0.1,0.32,lat*lee) * vCourse.g * (0.55+0.45*drift);
    snowC *= 1.0+vCourse.g*(0.06+0.31*ice)+0.1*dust;
    snowC *= mix(vec3(1.0),vec3(0.49,0.64,0.72),vCourse.b*(0.76+0.24*drift));
    tNw = normalize(mix(tNw,Ng,0.4*dust));
    tRough = mix(tRough,0.94,vCourse.g);
    tAo = mix(tAo,1.0,0.42*dust);
    tEmit += vec3(0.125,0.122,0.12)*dust*tAo;

    // Staggered crampon prints in sheltered powder. A soft raised edge
    // breaks around the heel. The shallower scuffs wash out at a distance.
    if (dust > 0.0) {
      float stride = s*2.04 + 0.12*sin(s*2.3);
      float toe = (fract(stride)-0.5)*3.22;
      float side = mod(floor(stride),2.0)*2.0-1.0;
      float trace = 0.57 + 0.067*sin(s*1.18) + side*(0.085+0.016*toe);
      float dx = (abs(lat)-trace)/(0.068+0.011*toe);
      float r = dx*dx + toe*toe + 0.44*(orh.b-0.5);
      float print = dust*(1.0-smoothstep(0.62,1.35,r));
      float rim = dust*(1.0-smoothstep(0.0,0.67,abs(r-0.95)));
      tNw = normalize(tNw + vec3(-dx*sign(lat),0.0,0.56*toe)*rim*0.88);
      float tread = smoothstep(0.15,0.87,cos(19.0*toe+2.3*abs(dx))) * (1.0-smoothstep(0.003,0.014,pwP));
      snowC *= mix(vec3(1.0),vec3(0.49,0.61,0.73),print);
      tAo *= 1.0-0.49*print;
      pShadow *= 1.0-(0.38+0.19*tread)*print;
    }

    if (vCourse.r > 0.0) {
      // Snow clings to high spots on the edges of the glaze. Vary the
      // depth of trapped air under the surface independently of sunlight.
      float milky = smoothstep(0.31,0.78,drift*0.57+orh2.b*0.28+orh.b*0.15);
      float margin = 1.4*vCourse.r*(1.0-vCourse.r);
      float glaze = smoothstep(0.04,0.89,vCourse.r+margin*(0.5-milky));
      vec3 blue = mix(vec3(0.07,0.237,0.38),vec3(0.36,0.61,0.71),milky);
      float frost = 0.0;
      if (dist < 9.0) {
        // Fine fissures lie below the wider fractures and shift under
        // the surface as the view changes. Filter both at grazing angles.
        vec2 q = mat2(0.8,-0.6,0.6,0.8)*face + vec2(orh.b,orh2.b)*0.022;
        float rime = vnoise2(q*vec2(22.1,33.7));
        float split = fault(q*vec2(2.8,4.9)) + 0.022*(rime-0.5);
        float hair = fault((face-V.xz*0.032)*vec2(9.2,7.3));
        float aaWidth = clamp(pwP*1.8,0.004,0.09);
        float vis = (1.0-smoothstep(0.004,0.034,pwP))*(1.0-smoothstep(5.0,9.0,dist));
        float lip = 1.0-smoothstep(0.001,0.006+aaWidth,abs(split));
        float branch = (1.0-smoothstep(0.0,0.016+aaWidth,abs(hair)))*(1.0-smoothstep(0.025,0.22,abs(split)));
        frost = vis * max(lip,branch*0.56) * (0.25+0.64*rime);
        blue *= 1.0-0.55*vis*(1.0-smoothstep(0.0,0.052,abs(split+0.015)));
        float crust = smoothstep(0.6,0.8,milky*0.48+rime*0.28+orh.b*0.24);
        blue = mix(blue,vec3(0.68,0.88,0.94),max(frost,crust*vis*0.59));
      }
      snowC = mix(snowC,blue,glaze);
      tNw = normalize(mix(tNw,Ng,glaze*(0.81-0.27*milky)));
      tRough = mix(tRough,0.14+0.19*milky+0.15*frost,glaze);
      float fresnel = pow(1.0-clamp(dot(tNw,V),0.0,1.0),4.0);
      vec3 scatter = vec3(0.005,0.046,0.085) + vec3(0.12,0.27,0.38)*fresnel;
      tEmit += (scatter + vec3(0.13,0.2,0.24)*frost)*glaze*tAo;
    }
  }
#endif
  if (dist < 3.0) {
    vec3 delta = P - uSpike.xyz;
    float radius = length(delta.xz);
    float hole = uSpike.w*(1.0-smoothstep(0.012,0.038,radius+0.012*(orh.b-0.5)));
    float rim = uSpike.w*exp(-pow(abs(radius-0.046)*60.0,2.0));
    tAo *= 1.0 - hole*0.6;
    pShadow *= 1.0 - hole*0.8;
    tNw = normalize(tNw + vec3(delta.x,0.0,delta.z)*(rim*5.0-hole*18.0));
    for (int i=0; i<2; ++i) {
      vec3 diff = (P-uFeet[i])*vec3(8.8,7.4,4.5);
      tAo *= 1.0-0.78*exp(-dot(diff,diff));
    }
  }
#endif
  vec3 alb = mix(rock, snowC, snow);
  // ---- sun-glint ice crystals ----
  // Submillimetre facets are anchored to the snow, and selected by the
  // half-vector. Reduce contrast as the footprint grows beyond a crystal.
  if (dist < 9.0 && snow > 0.5) {
    vec2 st = (P.xz + P.y*vec2(0.23,-0.37))*96.0;
    vec2 cell = floor(st);
    float facet = hash12(cell);
    vec2 uvGlint = fract(st) - 0.14 - 0.72*vec2(hash12(cell+9.9), hash12(cell-17.7));
    float width = clamp(pwP*42.0,0.065,0.32);
    float sparkle = 1.0-smoothstep(0.0,width*1.4,length(uvGlint));
    float gate = smoothstep(0.913,0.98,facet) * pow(max(0.0,cos(dot(V,vec3(9.0,6.0,13.0))+facet*120.0)),8.0);
    pShadow *= 1.0 + 6.5*gate*sparkle*(1.0-smoothstep(2.0,9.0,dist));
  }
#ifdef GRANITE
  tEmit += (vec3(0.012,0.013,0.017) + rock*vec3(0.18,0.20,0.22)) * tAo * (1.0-snow);
#endif
  // cool subsurface glow of snow in shade
  float shade = 1.0 - clamp(dot(tNw, uSunDir), 0.0, 1.0);
  tEmit += snow * vec3(0.018, 0.027, 0.037) * shade * tAo;
#ifdef BAND
  // Large soft bounce from the facing bank, even below the direct shadow line.
  tEmit += vec3(0.040,0.042,0.047) * (0.2+snow*0.8) * tAo * (0.5+0.5*orh2.r);
  float grain = hash13(floor(P*720.0)) - 0.5;
  alb *= 1.0 + grain*0.17*(1.0-smoothstep(0.75,3.0,dist));
#endif
  diffuseColor.rgb *= alb;
`;

export function makeTerrainMaterial(detail = 1, pom = false, band = false) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 1.0 });
  m.defines = {};
  m.shadowSide = THREE.DoubleSide;
  if (detail) m.defines.TEX = '';
  if (pom) {
    m.defines.POM = ''; m.defines.BAND = ''; m.defines.USE_AAO = '';
    // The rest of the climb shares this shader without allocating a course buffer.
    m.defaultAttributeValues = { aCourse: [0, 0, 0, 0] };
  }
  if (band) { m.defines.BAND = ''; m.defines.USE_AAO = ''; }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uDetail: { value: detail } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos, vWNorm;
        varying float vAo, vTrack;
        #ifdef USE_AAO
          attribute float aAo, aTrack;
        #endif
        #ifdef POM
          attribute vec4 aCourse;
          uniform float uRush;
          varying vec4 vCourse;
        #endif`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vWPos = (modelMatrix*vec4(transformed,1.0)).xyz;
        vWNorm = normalize(mat3(modelMatrix)*objectNormal);
        #ifdef USE_AAO
          vAo = aAo; vTrack = aTrack;
        #else
          vAo = 1.0; vTrack = 0.0;
        #endif
        #ifdef POM
          vCourse = aCourse*uRush;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix*vec4(tNw,0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += tEmit;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse *= pShadow; reflectedLight.directSpecular *= pShadow; vec3 aoT = tAo*mix(vec3(0.78, 0.91, 1.02), vec3(1.0), tAo*tAo); reflectedLight.indirectDiffuse *= aoT; reflectedLight.indirectSpecular *= aoT;')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos);\n if (uDbg > 0.5) { gl_FragColor.rgb = uDbg < 1.5 ? alb : uDbg < 2.5 ? tNw*0.5+0.5 : uDbg < 3.5 ? vec3(tAo) : uDbg < 4.5 ? vec3(pShadow) : uDbg < 5.5 ? vec3(vTrack) : vec3(fract(vWPos.y*5.0)); }');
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
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos2; uniform vec3 uSunDir; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uHazeA; uniform float uHazeB;\n' + NOISE_GLSL + PANO_GLSL + HAZE_GLSL)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos2);');
  };
  return m;
}

// First-person direct-light adjustment shared by the rig materials.
export function selfLit(m) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uSelfLit = shared.uSelfLit;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSelfLit;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse += material.diffuseColor * mix(vec3(0.10,0.13,0.18),vec3(0.24,0.20,0.16),uSelfLit) + vec3(0.005,0.006,0.008);');
  };
  m.customProgramCacheKey = () => 'selflit-' + m.type;
  return m;
}

export function makeSkyMaterial(withPano = true) {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.BackSide, depthWrite: false, depthTest: withPano,
    defines: withPano ? {} : { NO_PANO: '' },
    vertexShader: /* glsl */`varying vec3 vDir;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix*viewMatrix*wp; gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */`varying vec3 vDir;
      uniform vec3 uSunDir; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uTime;
      ${NOISE_GLSL}
      ${PANO_GLSL}
      void main(){
        vec3 d = normalize(vDir);
#ifdef NO_PANO
        float y = d.y;
        vec3 col = mix(vec3(0.45, 0.54, 0.66), vec3(0.15, 0.22, 0.37), pow(clamp(y, 0.0, 1.0), 0.5));
        if (y < 0.0) col = mix(vec3(0.42, 0.52, 0.72), vec3(0.40, 0.45, 0.55), 1.0 - smoothstep(-0.2, 0.0, y));
        col += uHazeSun*pow(max(dot(d, uSunDir), 0.0), 8.0)*0.4;
#else
        vec3 col = skyCol(d);
        float sd = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.95, 0.85)*smoothstep(0.99952, 0.99972, sd)*90.0;
        if (d.y > 0.12) {
          vec2 p = d.xz/(d.y + 0.1)*0.9 + vec2(uTime*0.004, uTime*0.001);
          float c = fbm2d(vec2(p.x*0.55 + p.y*0.35, p.y*3.4 - p.x*0.4)*1.3);
          c = smoothstep(0.55, 0.85, c)*smoothstep(0.12, 0.3, d.y)*(1.0 - smoothstep(0.6, 0.95, d.y));
          col = mix(col, vec3(1.0, 1.02, 1.08)*1.2 + uHazeSun*pow(sd, 8.0)*2.0, c*0.055);
        }
#endif
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
