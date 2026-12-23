// ARÊTE — first-person knife-edge ridge climb. Fixed 120 Hz simulation, spring camera, autopilot showcase.
import * as THREE from 'three';
import { heightAt, crestX, crestW, crestY, pathYaw, altitudeAt, trenchC, SUMMIT_S, SUMMIT_ALT, BASE_ALT } from './world.js';
import { buildWorld } from './terrain.js';
import { makeSkyMaterial, shared, SUN_DIR, loadTextures, bakeMountainShadow } from './shaders.js';
import { Body } from './body.js';
import { Weather } from './effects.js';
import { Post } from './post.js';
import { AlpineAudio } from './audio.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { clamp, lerp, smooth } from './noise.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const hud = new Hud();

// ---------- renderer & quality tier ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true, stencil: false });
} catch (e) { hud.fallback('This climb needs WebGL 2. Try a recent Chrome, Edge, Firefox or Safari.'); throw e; }
const gl = renderer.getContext();
let gpu = '';
try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch (e) {}
const software = /swiftshader|llvmpipe|software/i.test(gpu);
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const TIERS = {
  high: { name: 'high', dpr: 1.75, msaa: 4, shadow: 2048 },
  med: { name: 'med', dpr: 1.3, msaa: 2, shadow: 2048 },
  low: { name: 'low', dpr: 1.0, msaa: 0, shadow: 1024 },
};
let tier = TIERS[params.get('q')] || (software ? TIERS.low : touch ? TIERS.med : TIERS.high);
const lockTier = !!params.get('q');
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; // folded into the post pass
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); hud.fallback('The graphics context was lost. <a href="">Reload the climb</a>.'); });

// ---------- scene ----------
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, 1, 0.03, 60000);
camera.rotation.order = 'YXZ';
scene.add(camera);

const skyMat = makeSkyMaterial();
const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 24), skyMat);
sky.renderOrder = -10; sky.frustumCulled = false;
scene.add(sky);
// image-based ambient from the same sky (blue shadows, metal reflections)
{
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), makeSkyMaterial(false));
  envSky.renderOrder = -1;
  envScene.add(envSky);
  // ground hemisphere: sunlit snow bounce
  const gnd = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16, 0, Math.PI * 2, Math.PI / 2 + 0.05, Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.30, 0.38, 0.54), side: THREE.BackSide }));
  envScene.add(gnd);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.02, 0.1, 1000).texture;
  scene.environmentIntensity = 0.34;
  pm.dispose();
}
const sun = new THREE.DirectionalLight(new THREE.Color(0xffe0b4), 6.4);
sun.castShadow = true;
sun.shadow.mapSize.set(tier.shadow, tier.shadow);
// tight box around the climber: ~1.2 cm texels, so his silhouette (helmet, pack, axe) and every boot hole cast crisp shadows
const sc = sun.shadow.camera; sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 140;
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.018; sun.shadow.radius = 1.5;
scene.add(sun, sun.target);

const START_S_INIT = 40;
const world = buildWorld(scene, tier.name);
let texReady = false;
loadTextures(renderer).then(() => { texReady = true; });
world.band.update(START_S_INIT, Infinity);
const body = new Body(scene, camera);
const weather = new Weather(scene, tier.name);
// one-off sun-space height cascades for the mountain shadow: a 0.4 m cascade over the whole climb + a 7.8 m one over the range
{
  const cS = 300, near = { center: new THREE.Vector3(crestX(cS), crestY(cS), -cS), half: 430, size: tier.name === 'low' ? 1024 : 2048 };
  const far = { center: new THREE.Vector3(0, -500, -1500), half: 8000, size: tier.name === 'low' ? 1024 : 2048 };
  window.__mtnRT = bakeMountainShadow(renderer, scene, near, far);
}
// is a point in the sun? (CPU march against the same height field; used for the first-person body)
function sunVisible(x, y, z) {
  let t = 1.5;
  for (let i = 0; i < 220; i++) {
    const px = x + SUN_DIR.x * t, py = y + SUN_DIR.y * t, pz = z + SUN_DIR.z * t;
    if (py > 2400) return 1;
    if (heightAt(px, pz) > py) return 0;
    t += Math.max(1.2, t * 0.035);
  }
  return 1;
}
let selfLitT = 1, selfLitClock = 0;
const post = new Post(renderer, tier);
const audio = new AlpineAudio();
resize();
const input = new Input(canvas, touch);

function resize() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, tier.dpr);
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
  post.setSize(w, h, dpr);
  camera.aspect = w / h;
  camera.fov = w / h < 0.8 ? 84 : 68;
  body.arm.scale.setScalar(w / h < 0.8 ? 0.82 : 1); // portrait phones: wider so the crest + boots stay readable
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- game state ----------
const CHECKPOINTS = [0, 100, 200, 300, 400, 500];
const START_S = 40;
const G = {
  mode: 'auto', t: 0, s: START_S, lat: 0, latV: 0, b: 0, bV: 0,
  state: 'walk', stepping: false, stepT: 0, stepS0: 0, stepDur: 0.62, stepLen: 0.5, foot: 0, phase: 0,
  plant: 0, plantTarget: 0, plantHold: 0, swing: 0, axeCD: 0,
  wind: { base: 0.15, str: 0, dir: 1, t: 0, dur: 0, peak: 0, next: 4.5 },
  ex: 0, cp: 0, slipT: 0, slipDir: 0, arrestT: 0, arrestFrom: 0, fade: 0, fallT: 0,
  yaw: 0, pitch: -0.1, lookYaw: 0, lookPitch: -0.08, handoff: 0,
  bobY: 0, bobV: 0, rollKick: 0, shake: 0, summitT: -1, timer: 0, hudOn: true,
  feet: [{ x: 0, y: 0, z: 0, pitch: 0 }, { x: 0, y: 0, z: 0, pitch: 0 }], swingFrom: { x: 0, z: 0 },
};
function footAt(s, lat) { const x = crestX(s) + trenchC(s) + lat, z = -s; return { x, y: heightAt(x, z), z, pitch: 0 }; }
function placeFeet() {
  G.feet[0] = footAt(G.s + 0.12 - G.stepLen * 0.5, G.lat - 0.13);
  G.feet[1] = footAt(G.s + 0.12 + G.stepLen * 0.5, G.lat + 0.13);
  G.foot = 0; G.stepping = false;
}
function respawn(s) {
  G.s = s; G.lat = 0; G.latV = 0; G.b = 0; G.bV = 0; G.state = 'walk'; G.plant = 0; G.plantTarget = 0; G.slipT = 0; G.fallT = 0; G.summitT = -1;
  placeFeet();
}
placeFeet();

// ---------- autopilot director (the live showcase) ----------
const SHOTS = [ // [duration, yaw offset, pitch]
  [6.5, 0.05, -0.1], [3.8, -0.05, -1.08], [5.5, -0.95, -0.38], [4.5, 0.12, -0.14], [4.5, 1.05, -0.5], [3.5, 0.0, -0.75], [5.0, -0.35, 0.05],
];
const SHOT_T = SHOTS.reduce((a, s) => a + s[0], 0);
function director(t) {
  let u = t % SHOT_T;
  for (const [d, y, p] of SHOTS) { if (u < d) return [y + Math.sin(t * 0.37) * 0.05, p + Math.sin(t * 0.53) * 0.03]; u -= d; }
  return [0, -0.1];
}
let lookOverride = null; // test hook

function takeControl() {
  if (G.mode === 'play') return;
  G.mode = 'play'; G.handoff = 1; hud.title(false); audio.start(); hud.controls(touch);
}
function setAutopilot(on) {
  if (on) { G.mode = 'auto'; hud.title(true, true); } else takeControl();
}

// ---------- events ----------
input.on('action', () => { audio.start(); });
input.on('takeover', () => takeControl());
input.on('key', (k) => {
  if (k === 'h') { G.hudOn = !G.hudOn; hud.show(G.hudOn); }
  else if (k === 'p') setAutopilot(G.mode !== 'auto');
  else if (k === 'r') { respawn(G.summitT >= 0 ? START_S : CHECKPOINTS[G.cp]); hud.toast(G.cp ? 'Belay ' + fmtAlt(altitudeAt(CHECKPOINTS[G.cp])) : 'Base of the ridge'); }
  else if (k === 'm') hud.toast(audio.toggleMute() ? 'Sound off' : 'Sound on');
});

function fmtAlt(a) { return Math.round(a).toLocaleString('en-US') + ' m'; }

function plantAxe() {
  if (G.axeCD > 0) return;
  G.axeCD = 0.35; G.plantTarget = 1; G.plantHold = 0.9; G.swing = 1;
  const hard = G.state === 'slip' ? 1.3 : 1;
  setTimeout(() => {
    audio.axe(hard);
    const yaw = G.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const x = camera.position.x + fx * 0.55 + Math.cos(yaw) * 0.22, z = camera.position.z + fz * 0.55 - Math.sin(yaw) * 0.22;
    weather.burst(new THREE.Vector3(x, heightAt(x, z) + 0.02, z), 70, 1.8, 1.1);
    G.shake = 0.6 * hard; input.rumble(0.6, 90);
  }, 130);
  if (G.state === 'slip' && G.slipT < 1.9) { G.state = 'arrest'; G.arrestT = 0; G.arrestFrom = G.lat; hud.toast('Self-arrest!'); }
}

// ---------- simulation ----------
function sim(dt) {
  G.t += dt; G.axeCD = Math.max(0, G.axeCD - dt);
  const auto = G.mode === 'auto';
  const I = input.state();
  // wind gusts
  const W = G.wind; W.t += dt;
  if (W.dur > 0) { const u = W.t / W.dur; W.str = u >= 1 ? 0 : W.peak * Math.pow(Math.sin(Math.PI * u), 1.4); if (u >= 1) { W.dur = 0; W.t = 0; W.next = 6 + Math.random() * 7; } }
  else if (W.t > W.next) { W.t = 0; W.dur = 2.6 + Math.random() * 2.2; W.dir = Math.random() < 0.5 ? -1 : 1; W.peak = 0.75 + Math.random() * 0.6 + smooth(0, SUMMIT_S, G.s) * 0.35; }
  const windF = W.dir * (W.str + 0.06 * Math.sin(G.t * 0.7) * W.base);

  let fwd = I.fwd, steer = I.steer;
  if (auto) {
    fwd = G.state === 'walk' && G.summitT < 0;
    steer = clamp(-(G.b * 2.6 + G.bV * 0.9 + G.lat * 2.0) - windF * 0.62, -1, 1);
    if (W.str > 1.05 && G.plant < 0.1 && G.axeCD <= 0 && Math.random() < 0.02) plantAxe();
  } else if (I.plant) plantAxe();

  // axe plant spring
  if (G.plantHold > 0) { G.plantHold -= dt; if (G.plantHold <= 0 && !(I.plantHeld && !auto)) G.plantTarget = 0; }
  if (I.plantHeld && !auto && G.plantTarget > 0) G.plantHold = Math.max(G.plantHold, 0.05);
  G.plant += (G.plantTarget - G.plant) * (1 - Math.exp(-dt * (G.plantTarget > G.plant ? 14 : 6)));
  G.swing = Math.max(0, G.swing - dt * 5);
  const anchored = G.plant > 0.6;

  if (G.state === 'walk' || G.state === 'summit') {
    // balance: inverted pendulum + wind + counter-lean
    let acc = G.b * 0.75 + windF * 1.35 + steer * 2.3 - G.bV * 2.2;
    if (anchored) acc = -G.b * 9 - G.bV * 6;
    G.bV += acc * dt; G.b += G.bV * dt;
    G.latV += ((G.b * 0.5 + steer * 0.18) - G.latV) * Math.min(1, dt * 4);
    if (!anchored) G.lat += G.latV * dt;
    if (auto) { G.b = clamp(G.b, -0.6, 0.6); G.lat = clamp(G.lat, -0.12, 0.12); } // the showcase never falls
    const lim = crestW(G.s) + 0.32;
    if (G.state === 'walk' && !auto && (Math.abs(G.b) > 1 || Math.abs(G.lat) > lim)) {
      G.state = 'slip'; G.slipT = 0; G.slipDir = Math.sign(Math.abs(G.b) > 1 ? G.b : G.lat) || 1; G.stepping = false;
      hud.toast('Slipping — plant the axe!'); G.shake = 0.8;
    }
    // stepping
    if (G.state === 'walk' && !G.stepping && fwd && !anchored && G.s < SUMMIT_S) {
      G.stepping = true; G.stepT = 0; G.stepS0 = G.s;
      const f = G.feet[G.foot]; G.swingFrom = { x: f.x, y: f.y, z: f.z };
      G.stepDur = 0.6 + G.ex * 0.22 + smooth(0, SUMMIT_S, G.s) * 0.08;
    }
    if (G.stepping) {
      const e0 = G.stepT; G.stepT = Math.min(1, G.stepT + dt / G.stepDur);
      const ease = (u) => u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
      G.s += G.stepLen * (ease(G.stepT) - ease(e0));
      G.phase = G.foot * 0.5 + G.stepT * 0.5;
      const to = footAt(G.stepS0 + 0.12 + G.stepLen * 1.5, G.lat + (G.foot ? 0.13 : -0.13));
      const u = G.stepT, k = u * u * (3 - 2 * u);
      const f = G.feet[G.foot];
      f.x = lerp(G.swingFrom.x, to.x, k); f.z = lerp(G.swingFrom.z, to.z, k);
      f.y = lerp(G.swingFrom.y, to.y, k) + Math.sin(Math.PI * u) * 0.17;
      f.pitch = Math.sin(Math.PI * u) * 0.35 - (u > 0.8 ? (1 - u) * 0.6 : 0);
      if (G.stepT >= 1) { // footfall
        f.y = to.y; f.pitch = 0;
        G.stepping = false; audio.step(G.foot, 1); 
        G.bobV -= 0.55; G.rollKick += G.foot ? -0.012 : 0.012; G.b += (Math.random() - 0.5) * 0.06;
        weather.burst(new THREE.Vector3(f.x, f.y + 0.02, f.z), 6, 0.5, 0.4);
        G.foot ^= 1; G.ex = Math.min(1, G.ex + 0.035);
      }
    } else G.ex = Math.max(0, G.ex - dt * 0.05);
    // checkpoints & summit
    for (let i = CHECKPOINTS.length - 1; i > G.cp; i--) if (G.s >= CHECKPOINTS[i]) { G.cp = i; if (!auto) hud.toast('Belay ' + fmtAlt(altitudeAt(CHECKPOINTS[i]))); break; }
    if (G.s >= SUMMIT_S - 0.3 && G.summitT < 0) { G.summitT = 0; G.state = 'summit'; hud.toast('Summit — ' + fmtAlt(SUMMIT_ALT), 6); if (auto) setTimeout(() => { if (G.mode === 'auto') respawn(START_S); }, 9000); }
    if (G.summitT >= 0) G.summitT += dt;
    if (G.mode === 'play' && G.summitT < 0) G.timer += dt;
  } else if (G.state === 'slip') {
    G.slipT += dt;
    G.lat += G.slipDir * (0.5 + G.slipT * 2.6) * dt;
    G.b = G.slipDir * (1 + G.slipT * 0.6);
    if (auto && G.slipT > 0.35) plantAxe();
    if (G.slipT > 1.9) { G.state = 'fall'; G.fallT = 0; hud.toast('Fall. Back to the last belay.'); }
  } else if (G.state === 'arrest') {
    G.arrestT += dt; const u = smooth(0.35, 2.0, G.arrestT);
    G.lat = lerp(G.arrestFrom, 0, u); G.b = lerp(G.b, 0, 1 - Math.exp(-dt * 3)); G.bV = 0; G.plantTarget = u < 1 ? 1 : 0;
    if (G.arrestT > 2.1) { G.state = 'walk'; G.b = 0; G.bV = 0; placeFeet(); }
  } else if (G.state === 'fall') {
    G.fallT += dt; G.lat += G.slipDir * 6 * dt;
    if (G.fallT > 1.4) respawn(CHECKPOINTS[G.cp]);
  }
  if (G.state !== 'walk' && G.state !== 'summit') { // feet follow the body while sliding
    for (let k = 0; k < 2; k++) { const f = footAt(G.s + (k ? 0.25 : -0.25), G.lat + (k ? 0.12 : -0.12)); G.feet[k] = f; }
  }
  // look
  const bodyYaw = pathYaw(G.s);
  if (auto) {
    const [ty, tp] = lookOverride || director(G.t);
    const k = 1 - Math.exp(-dt * 1.6);
    G.lookYaw += (ty - G.lookYaw) * k; G.lookPitch += (tp - G.lookPitch) * k;
  } else {
    G.lookYaw += I.lookX; G.lookPitch = clamp(G.lookPitch + I.lookY, -1.4, 0.95);
    if (G.handoff > 0) { const k = 1 - Math.exp(-dt * 2.6); G.lookYaw += (0 - G.lookYaw) * k * G.handoff; G.lookPitch += (-0.1 - G.lookPitch) * k * G.handoff; G.handoff = Math.max(0, G.handoff - dt); }
    if (Math.abs(I.lookX) + Math.abs(I.lookY) > 0.002) G.handoff = 0;
  }
  G.yaw = bodyYaw + G.lookYaw;
  // camera bob spring
  G.bobV += (-G.bobY * 120 - G.bobV * 14) * dt; G.bobY += G.bobV * dt;
  G.rollKick *= Math.exp(-dt * 5); G.shake *= Math.exp(-dt * 6);
}

// ---------- render-side update ----------
const tmp = new THREE.Vector3();
function frame(dt) {
  const t = G.t;
  const x = crestX(G.s) + trenchC(G.s) + G.lat, z = -G.s;
  const gT = Math.max(heightAt(x, z), (G.feet[0].y + G.feet[1].y) * 0.5 - 0.05);
  G.gY = G.gY == null || Math.abs(gT - G.gY) > 3 ? gT : G.gY + (gT - G.gY) * Math.min(1, dt * 5);
  const ground = G.gY;
  const crouch = G.plant * 0.2 + (G.state === 'slip' ? 0.35 : 0) + (G.state === 'arrest' ? 0.3 * (1 - smooth(0.3, 2, G.arrestT)) : 0);
  const sway = Math.sin(G.phase * Math.PI * 2) * 0.022;
  const eye = tmp.set(x + Math.cos(G.yaw) * sway, ground + 1.63 - crouch + G.bobY * 0.12 + Math.abs(Math.sin(G.phase * Math.PI * 2)) * 0.012, z - Math.sin(G.yaw) * sway);
  camera.position.copy(eye); if (window.__camOff) camera.position.add(window.__camOff);
  const gust = G.wind.str;
  const shakeN = (G.shake + gust * 0.08) * 0.02;
  camera.rotation.set(
    G.lookPitch + G.bobY * 0.05 + (Math.random() - 0.5) * shakeN,
    G.yaw + (Math.random() - 0.5) * shakeN,
    -G.b * 0.2 + G.rollKick + (G.state === 'fall' ? -G.slipDir * G.fallT * 0.8 : 0) + Math.sin(t * 7.3) * gust * 0.004);
  sky.position.copy(camera.position);
  // sun + shadow box follow the climber
  { const by = pathYaw(G.s), fx = -Math.sin(by), fz = -Math.cos(by); sun.target.position.set(eye.x + fx * 5, eye.y - 1.2, eye.z + fz * 5); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 70); }
  selfLitClock -= dt; if (selfLitClock <= 0) { selfLitClock = 0.1; selfLitT = sunVisible(eye.x, eye.y - 0.4, eye.z); }
  shared.uSelfLit.value += (selfLitT - shared.uSelfLit.value) * Math.min(1, dt * 4);
  world.band.update(G.s);
  shared.uTime.value = t;
  body.arm.position.copy(camera.position);
  body.arm.rotation.set(G.lookPitch * 0.42 - 0.02 + G.bobY * 0.03, G.yaw, camera.rotation.z * 0.6, 'YXZ');
  body.updateArm(G.plant, G.phase, t, G.b, G.swing);
  body.updateLegs(eye, pathYaw(G.s), G.feet, crouch, G.lookYaw, G.b);
  shared.uStorm.value = weather.update(dt, camera, G.wind.dir, gust, t, G.s);
  const slipK = G.state === 'slip' ? clamp(G.slipT / 1.2, 0, 1) : G.state === 'fall' ? 1 : 0;
  const fu = post.final.uniforms;
  fu.uFrost.value += ((gust * 0.45 + slipK * 0.6) - fu.uFrost.value) * Math.min(1, dt * 3);
  fu.uSlip.value += (slipK - fu.uSlip.value) * Math.min(1, dt * 6);
  fu.uFade.value = Math.min(1, G.state === 'fall' && G.mode === 'play' ? smooth(0.4, 1.4, G.fallT) : Math.max(0, fu.uFade.value - dt * 1.5));
  audio.update(dt, { wind: G.wind.base + gust * 0.5, gust, exertion: G.ex, slip: slipK, altitude: smooth(0, SUMMIT_S, G.s) });
  hud.update({ alt: altitudeAt(G.s), b: G.b, gust, windDir: G.wind.dir, plant: G.plant, auto: G.mode === 'auto', state: G.state, timer: G.timer, summit: G.summitT >= 0 });
}

// ---------- loop ----------
let last = performance.now(), acc = 0, frames = 0, ftAvg = 16, tierClock = 0;
const STEP = 1 / 120;
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = Math.max(last, now); // rAF stamps can predate the last long task
  if (window.__areteFixedDt) dt = window.__areteFixedDt;
  acc += dt; let n = 0;
  while (acc >= STEP && n < 24) { sim(STEP); acc -= STEP; n++; }
  if (n >= 24) acc = 0;
  frame(dt);
  post.render(scene, camera, G.t);
  frames++;
  ftAvg = ftAvg * 0.95 + dt * 1000 * 0.05; tierClock += dt;
  if (!lockTier && tierClock > 4 && ftAvg > 26 && tier !== TIERS.low) { tier = tier === TIERS.high ? TIERS.med : TIERS.low; tierClock = 0; resize(); }
}
requestAnimationFrame(loop);
hud.title(true);

// ---------- test / debug hooks ----------
window.ARETE = {
  G, get frames() { return frames; }, tier: () => tier.name, gpu, get ready() { return texReady && world.band.pending === 0; },
  look(yaw, pitch) { lookOverride = yaw == null ? null : [yaw, pitch]; },
  takeControl, plantAxe, respawn,
  gust(dir = 1, peak = 1.3, dur = 4) { Object.assign(G.wind, { dir, peak, dur, t: dur * 0.45 }); },
  setLook(yaw, pitch) { G.lookYaw = yaw; G.lookPitch = pitch; },
  renderer, heightAt, crestX, weather,
  stats() { const r = renderer.info.render; return { bodyTris: body.triangles(), peakTris: world.peakTris.reduce((a, b) => a + b, 0), frameTris: r.triangles, calls: r.calls, fineChunks: world.band.fine.size, selfLit: +shared.uSelfLit.value.toFixed(2), storm: +shared.uStorm.value.toFixed(2) }; },
  hideTitle() { hud.title(false); }, showTitle() { hud.title(true); }, world, scene, camera, THREE, shared, post, body,
};
