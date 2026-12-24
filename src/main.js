// ARÊTE — first-person knife-edge ridge climb. Fixed 120 Hz simulation, spring camera, autopilot showcase.
import * as THREE from 'three';
import { heightAt, ridgeH, crestX, crestW, BELAYS as CHECKPOINTS, pathYaw, altitudeAt, trenchC, SUMMIT_S, SUMMIT_ALT } from './world.js';
import { buildWorld } from './terrain.js';
import { makeSkyMaterial, shared, SUN_DIR, loadTextures } from './shaders.js';
import { buildGranite } from './granite.js';
import { Body } from './body.js';
import { Weather } from './effects.js';
import { Post } from './post.js';
import { AlpineAudio } from './audio.js';
import { Input } from './input.js';
import { START, terrainAt } from './course.js';
import { newRace, notify, updateWind, resolvePlant, balanceRush, recoverRush, checkRace, IMPACT } from './rush.js';
import { buildRushMarkers } from './rush-markers.js';
import { RaceUI } from './rush-ui.js';
import { Hud } from './hud.js';
import { clamp, lerp, smooth } from './noise.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const hud = new Hud();

// ---------- renderer & quality tier ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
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
let tier = (Object.hasOwn(TIERS, params.get('q')) && TIERS[params.get('q')]) || (software ? TIERS.low : touch ? TIERS.med : TIERS.high);
const lockTier = Object.hasOwn(TIERS, params.get('q'));
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; // folded into the post pass
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); hud.fallback('The graphics context was lost. <a href="">Reload the climb</a>.'); });

// ---------- scene ----------
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, 1, 0.055, 14000);
camera.rotation.order = 'YXZ';
scene.add(camera);

// The opaque terrain fills depth first. Only visible sky pixels need to
// evaluate the projections and haze. Keep the dome inside the far plane.
const skyMat = makeSkyMaterial();
const sky = new THREE.Mesh(new THREE.SphereGeometry(12000, 48, 24), skyMat);
sky.renderOrder = 10; sky.frustumCulled = false;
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
  scene.environmentIntensity = 0.39;
  pm.dispose();
}
const sun = new THREE.DirectionalLight(new THREE.Color(0xffe4b9), 6.35);
sun.castShadow = true;
sun.shadow.mapSize.set(tier.shadow, tier.shadow);
// Fit the shadow map to the near snow and the contact points of the gear.
const sc = sun.shadow.camera;
Object.assign(sc, {left:-8, right:8, top:8, bottom:-8, near:42, far:96});
sc.updateProjectionMatrix();
sun.shadow.bias = -0.00006; sun.shadow.normalBias = 0.005;
scene.add(sun, sun.target);

const START_S = START;
const audio = new AlpineAudio();
const world = buildWorld(scene, tier.name);
const inShade = buildGranite(scene);
const markers = buildRushMarkers(scene);
let shadeClock = 0, sunlit = 1;
let texReady = false;
const body = new Body(scene, camera);
world.band.update(START_S, Infinity);
Promise.all([loadTextures(renderer), body.ready]).then(() => { texReady = true; }).catch(error => {
  hud.fallback('Unable to load the mountain. <a href="">Retry</a>');
  console.error(error);
});
const weather = new Weather(scene, tier === TIERS.low ? 320 : 900);
const post = new Post(renderer, tier);
resize();
const input = new Input(canvas, touch);

function resize() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, tier.dpr);
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
  post.setSize(w, h, dpr);
  camera.aspect = w / h;
  camera.fov = lerp(77, 54, smooth(0.65, 1.45, w / h));
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- game state ----------
const G = {
  mode: 'auto', rush: null, t: 0, s: START_S, lat: 0, latV: 0, b: 0, bV: 0,
  state: 'walk', stepping: false, stepT: 0, stepS0: 0, stepDur: 0.62, stepLen: 0.5, foot: 0, phase: 0,
  plant: 0, plantTarget: 0, plantHold: 0, swing: 0, axeCD: 0,
  wind: { base: 0.15, str: 0, dir: 1, t: 0, dur: 0, peak: 0, next: 4.5 },
  ex: 0, cp: 0, slipT: 0, slipDir: 0, arrestT: 0, arrestFrom: 0, fade: 0, fallT: 0,
  yaw: 0, lookYaw: 0, lookPitch: 0.09, handoff: 0,
  impact: 0, anchor: new THREE.Vector3(), anchorLat: 0, glance: 0, followAxe: false,
  bobY: 0, bobV: 0, rollKick: 0, shake: 0, summitT: -1, timer: 0, hudOn: true,
  feet: [{ x: 0, y: 0, z: 0, pitch: 0 }, { x: 0, y: 0, z: 0, pitch: 0 }], swingFrom: { x: 0, z: 0 },
};
// Support the sole at heel, instep and toe. A single point lets the forefoot
// disappear uphill, especially where a print meets the lip of the trench.
function footAt(s, lat) {
  const x = crestX(s) + trenchC(s) + lat, z = -s, yaw = pathYaw(s);
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const toe = heightAt(x + dx * 0.18, z + dz * 0.18);
  const heel = heightAt(x - dx * 0.09, z - dz * 0.09);
  const y = Math.max(heightAt(x, z) - 0.012, (toe + 2 * heel) / 3);
  return {x, y, z, pitch: clamp(Math.atan2(toe - heel, 0.27), -0.3, 0.73)};
}
function placeFeet() {
  G.feet[0] = footAt(G.s + 0.12 - G.stepLen * 0.5, G.lat - 0.13);
  G.feet[1] = footAt(G.s + 0.12 + G.stepLen * 0.5, G.lat + 0.13);
  G.foot = 0; G.stepping = false;
}
function respawn(s) {
  audio.reset();
  const fresh = G.summitT >= 0;
  shadeClock = 0;
  Object.assign(G, {
    s, lat:0, latV:0, b:0, bV:0, state:'walk', stepT:0, phase:0, gY:null,
    plant:0, plantTarget:0, plantHold:0, swing:0, axeCD:0, impact:0, glance:0, followAxe:false,
    slipT:0, fallT:0, arrestT:0, summitT:-1, shake:0, rollKick:0, bobY:0, bobV:0,
    cp:Math.max(0, CHECKPOINTS.findLastIndex(cp => cp <= s)),
  });
  if (fresh) { G.timer = 0; G.ex = 0; }
  placeFeet();
}
placeFeet();

// ---------- autopilot director (the live showcase) ----------
const SHOTS = [ // [duration, yaw offset, pitch]
  [5.0, 0, 0.09], [3.5, axeYaw, -0.68], [4.0, 0, -1.26], [5.5, 0.02, 0.05],
  [4.3, -0.95, -0.26], [4.8, 0, 0.04], [3.6, -0.08, -0.79], [4.3, 0.83, -0.18],
];
const SHOT_T = SHOTS.reduce((a, s) => a + s[0], 0);
function axeYaw() {
  return lerp(-0.66, -0.36, smooth(0.5, 1.37, camera.aspect));
}
function director(t) {
  let u = t % SHOT_T;
  for (const [d, y, p] of SHOTS) { if (u < d) return [(typeof y === 'function' ? y() : y) + Math.sin(t * 0.37) * 0.017, p + Math.sin(t * 0.53) * 0.03]; u -= d; }
  return [0, -0.1];
}
let lookOverride = null; // test hook

const ui = new RaceUI(command, touch, audio.muted);
function takeControl() {
  if (G.mode !== 'auto' || ui.panel) return;
  G.mode = 'play'; G.handoff = 1; hud.title(false); audio.start(); hud.controls(touch);
  ui.mode('play');
}
function setAutopilot(on) {
  if (on) {
    if (document.pointerLockElement) document.exitPointerLock();
    G.mode = 'auto'; G.hudOn = true;
    hud.show(true); hud.title(true, true); ui.mode('auto');
  }
  else takeControl();
}
function startMode(mode) {
  ui.close();
  audio.setPaused(false);
  input.clear(mode === 'rush' && G.mode === 'rush');
  G.rush = mode === 'rush' ? newRace() : null;
  respawn(START);
  Object.assign(G, { t:0, timer:0, ex:0, handoff:0, lookYaw:0, lookPitch:G.rush ? 0.2 : 0.09,
    hudOn:true, mode, wind:{base:0.15, str:0, dir:1, t:0, dur:0, peak:0, next:4.5} });
  acc = 0;
  last = performance.now();
  lookOverride = null;
  for (const key of ['uFade', 'uSlip', 'uFrost']) post.final.uniforms[key].value = 0;
  input.racing = !!G.rush;
  hud.show(true);
  hud.title(mode === 'auto');
  hud.controls(touch);
  hud.toast('', 0);
  ui.mode(mode);
  audio.start();
}
function openPanel(panel) {
  if (document.pointerLockElement) document.exitPointerLock();
  input.clear();
  if (G.rush) G.rush.paused = true;
  audio.setPaused(true);
  ui.open(panel, G);
}
function closePanel() {
  if (G.rush) G.rush.paused = false;
  input.clear();
  last = performance.now();
  acc = 0;
  ui.close();
  audio.setPaused(false);
}
function command(k) {
  if (k === 'start') k = ui.panel ? 'resume' : G.mode === 'auto' || G.state === 'finish' ? 'rush' : 'pause';
  if (k === 'back') {
    if (!ui.panel && G.state !== 'finish') return;
    k = G.mode === 'auto' ? 'resume' : 'menu';
  }
  if (k === 'mute' || k === 'm') {
    const muted = audio.toggleMute();
    ui.sound(muted);
    if (!ui.panel && G.mode === 'play') hud.toast(muted ? 'Sound off' : 'Sound on');
  } else if (k === 'rush' || (k === 'r' && G.rush)) startMode('rush');
  else if (k === 'free') {
    if (G.mode === 'auto' && !ui.panel) takeControl();
    else startMode('play');
  } else if (k === 'menu') startMode('auto');
  else if (k === 'controls') openPanel('controls');
  else if (k === 'enter' && (G.mode === 'auto' || G.state === 'finish') && !ui.panel) startMode('rush');
  else if (k === 'resume' || k === 'escape' || k === 'pause' || k === 'p') {
    if (ui.panel) closePanel();
    else if (G.state === 'finish') startMode('auto');
    else if (k === 'p' && !G.rush) setAutopilot(G.mode !== 'auto');
    else if (G.mode !== 'auto') openPanel('pause');
  } else if (!ui.panel && G.state !== 'finish') {
    if (k === 'h') { G.hudOn = !G.hudOn; hud.show(G.hudOn); }
    else if (k === 'r') {
      respawn(G.summitT >= 0 ? START_S : CHECKPOINTS[G.cp]);
      hud.toast(G.cp ? 'Belay ' + fmtAlt(altitudeAt(CHECKPOINTS[G.cp])) : 'Base of the ridge');
    }
  }
}
input.on('action', () => { if (!ui.panel && G.mode !== 'auto') audio.start(); });
input.on('takeover', takeControl);
input.on('key', command);
function leaveRace() {
  if (G.rush && !ui.panel && G.state !== 'finish') openPanel('pause');
}
addEventListener('blur', leaveRace);
document.addEventListener('visibilitychange', () => { if (document.hidden) leaveRace(); });

function fmtAlt(a) { return Math.round(a).toLocaleString('en-US') + ' m'; }

function plantAxe() {
  if (G.axeCD > 0 || G.state === 'fall' || G.state === 'arrest') return;
  G.axeCD = 0.35; G.plantTarget = 1; G.plantHold = 0.9; G.swing = 1;
  G.impact = IMPACT;
  if (G.rush) {
    G.rush.axeStart = G.timer;
    G.rush.bufferedUntil = 0;
    G.plantHold = 0.43;
    G.axeCD = 0.64;
  }
  G.followAxe = G.mode !== 'auto' && G.state === 'walk' &&
    Math.abs(G.lookYaw) < 0.25 && G.lookPitch > -0.35 && G.lookPitch < 0.25;
  // Plant on the right bank beside the end of the current step. The contact
  // point stays fixed when turning the head, including during the hold.
  const s = (G.stepping ? G.stepS0 + G.stepLen : G.s) + 0.65;
  const x = crestX(s) + trenchC(s) + 0.455 + G.lat;
  G.anchor.set(x, heightAt(x, -s), -s);
  G.anchorLat = G.lat;
  if (G.state === 'slip' && G.slipT < 1.9) {
    G.state = 'arrest'; G.arrestT = 0; G.arrestFrom = G.lat; if (G.rush) G.rush.saves++;
    else hud.toast('Self-arrest!');
  }
}

// ---------- simulation ----------
function sim(dt) {
  if (ui.panel || G.state === 'finish') return;
  G.t += dt; G.axeCD = Math.max(0, G.axeCD - dt);
  const I = input.state();
  const auto = G.mode === 'auto';
  const race = G.rush, W = G.wind;
  if (race) {
    updateWind(G, dt);
  } else {
    W.t += dt;
    if (W.dur > 0) { const u = W.t / W.dur; W.str = u >= 1 ? 0 : W.peak * Math.pow(Math.sin(Math.PI * u), 1.4); if (u >= 1) { W.dur = 0; W.t = 0; W.next = 6 + Math.random() * 7; } }
    else if (W.t > W.next) { W.t = 0; W.dur = 2.6 + Math.random() * 2.2; W.dir = Math.random() < 0.5 ? -1 : 1; W.peak = 0.75 + Math.random() * 0.6 + smooth(0, SUMMIT_S, G.s) * 0.35; }
  }
  const windF = W.dir * (W.str + 0.06 * Math.sin(G.t * 0.7) * W.base);
  let fwd = I.fwd, steer = I.steer;
  if (auto) {
    fwd = G.state === 'walk' && G.summitT < 0;
    steer = clamp(-(G.b * 2.6 + G.bV * 0.9 + G.lat * 2.0) - windF * 0.62, -1, 1);
    // One deliberate placement during the downward glance of each tour.
    const shot = G.t % SHOT_T;
    if (shot >= 6.15 && shot < 6.15 + dt && !lookOverride) { plantAxe(); G.plantHold = 1.55; }
  } else if (race) {
    // Forgive taps just before the previous swing has fully recovered.
    if (I.plant && (G.state === 'walk' || G.state === 'slip')) race.bufferedUntil = G.timer + 0.12;
    if (G.timer <= race.bufferedUntil || (I.plantHeld && !G.plantTarget)) plantAxe();
  } else if (I.plant) plantAxe();

  // Run the sound, vibration and snow ejection from the same simulation tick.
  if (G.impact > 0 && (G.impact -= dt) <= 0) {
    if (race) resolvePlant(G);
    const hard = G.state === 'arrest' ? 1.3 : 1;
    audio.axe(hard);
    weather.burst(G.anchor, 45, 1.45, 0.96);
    G.shake = 0.5 * hard;
    input.rumble(0.6, 90);
  }
  // axe plant spring
  if (G.plantHold > 0) { G.plantHold -= dt; if (G.plantHold <= 0 && !(I.plantHeld && !auto)) G.plantTarget = 0; }
  if (I.plantHeld && !auto && G.plantTarget > 0) G.plantHold = Math.max(G.plantHold, 0.05);
  G.plant += (G.plantTarget - G.plant) * (1 - Math.exp(-dt * (G.plantTarget > G.plant ? 14 : 6)));
  G.swing = Math.max(0, G.swing - dt * 5);
  const anchored = G.plant > 0.6;

  if (G.state === 'walk' || G.state === 'summit') {
    let unstable;
    if (race) {
      fwd = true;
      unstable = balanceRush(G, I, dt, anchored);
    } else {
      // balance: inverted pendulum + wind + counter-lean
      let acc = G.b * 0.75 + windF * 1.35 + steer * 2.3 - G.bV * 2.2;
      if (anchored) acc = -G.b * 9 - G.bV * 6;
      G.bV += acc * dt; G.b += G.bV * dt;
      G.latV += ((G.b * 0.5 + steer * 0.18) - G.latV) * Math.min(1, dt * 4);
      if (!anchored) G.lat += G.latV * dt;
      if (auto) { G.b = clamp(G.b, -0.6, 0.6); G.lat = clamp(G.lat, -0.12, 0.12); } // the showcase never falls
      const lim = crestW(G.s) + 0.32;
      unstable = Math.abs(G.b) > 1 || Math.abs(G.lat) > lim;
    }
    if (G.state === 'walk' && !auto && unstable) {
      G.state = 'slip'; G.slipT = 0; G.slipDir = Math.sign(Math.abs(G.b) > 1 ? G.b : G.lat) || 1; G.stepping = false;
      audio.slide(G.slipDir);
      if (race) {
        race.slips++;
        race.speed = race.momentum = race.boostUntil = G.axeCD = 0;
        // No fractional stride can buy progress by repeatedly falling.
        G.s = G.stepS0 = START + Math.floor((G.s - START + 1e-6) / G.stepLen) * G.stepLen;
      } else hud.toast('Slipping — plant the axe!');
      G.shake = 0.8;
    }
    // stepping
    if (G.state === 'walk' && !G.stepping && fwd && !G.plantTarget && !anchored && G.s < SUMMIT_S) {
      G.stepping = true; G.stepT = 0; G.stepS0 = G.s;
      const f = G.feet[G.foot]; G.swingFrom = { ...f };
      if (race) {
        G.stepDur = G.stepLen / race.speed;
        race.landing = G.lat;
      } else G.stepDur = 0.6 + G.ex * 0.22 + smooth(0, SUMMIT_S, G.s) * 0.08;
    }
    if (G.stepping) {
      const e0 = G.stepT; G.stepT = Math.min(1, G.stepT + dt / G.stepDur);
      const ease = (u) => u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
      G.s += G.stepLen * (ease(G.stepT) - ease(e0));
      G.phase = G.foot * 0.5 + G.stepT * 0.5;
      // Commit the landing before the sole touches down. Steering the last
      // quarter of a stride can only affect the following foot.
      if (race && G.stepT < 0.74) race.landing = G.lat + G.latV * G.stepDur * (1 - G.stepT);
      const landing = (race ? race.landing : G.lat) + (G.foot ? 0.13 : -0.13);
      const to = footAt(G.stepS0 + 0.12 + G.stepLen * 1.5, landing);
      const u = G.stepT, k = u * u * (3 - 2 * u);
      const f = G.feet[G.foot];
      f.x = lerp(G.swingFrom.x, to.x, k); f.z = lerp(G.swingFrom.z, to.z, k);
      f.y = lerp(G.swingFrom.y, to.y, k) + Math.sin(Math.PI * u) * 0.21;
      f.pitch = lerp(G.swingFrom.pitch, to.pitch, k) - Math.sin(Math.PI * 2 * u) * 0.17;
      if (G.stepT >= 1) { // footfall
        f.y = to.y; f.pitch = to.pitch;
        G.stepping = false;
        if (race) {
          const surface = terrainAt(-f.z, landing);
          audio.step(G.foot, 1 - surface.powder, surface.ice);
        } else {
          const surface = {};
          ridgeH(f.x, f.z, surface);
          audio.step(G.foot, surface.track);
          G.b += (Math.random() - 0.5) * 0.06;
        }
        G.bobV -= 0.55; G.rollKick += G.foot ? -0.012 : 0.012;
        weather.burst(new THREE.Vector3(f.x, f.y + 0.02, f.z), 6, 0.5, 0.4);
        G.foot ^= 1; if (!race) G.ex = Math.min(1, G.ex + 0.035);
      }
    } else G.ex = Math.max(0, G.ex - dt * 0.05);
    if (race) {
      checkRace(G);
      if (G.state === 'finish') {
        if (document.pointerLockElement) document.exitPointerLock();
        ui.finish(G);
      }
    } else {
      // checkpoints & summit
      for (let i = CHECKPOINTS.length - 1; i > G.cp; i--) if (G.s >= CHECKPOINTS[i]) { G.cp = i; if (!auto) hud.toast('Belay ' + fmtAlt(altitudeAt(CHECKPOINTS[i]))); break; }
      if (G.s >= SUMMIT_S - 0.3 && G.summitT < 0) { G.summitT = 0; G.state = 'summit'; hud.toast('Summit — ' + fmtAlt(SUMMIT_ALT), 6); }
      if (G.summitT >= 0) G.summitT += dt;
      if (auto && G.summitT > 9) respawn(START_S);
      if (G.mode === 'play' && G.summitT < 0) G.timer += dt;
    }
  } else if (G.state === 'slip') {
    G.slipT += dt;
    G.lat += G.slipDir * (0.5 + G.slipT * 2.6) * dt;
    G.b = G.slipDir * (1 + G.slipT * 0.6);
    if (auto && G.slipT > 0.35) plantAxe();
    if (G.slipT > 1.9) { G.state = 'fall'; G.fallT = 0; if (!race) hud.toast('Fall. Back to the last belay.'); }
  } else if (G.state === 'arrest') {
    G.arrestT += dt; const u = smooth(0.35, 2.0, G.arrestT);
    G.lat = lerp(G.arrestFrom, 0, u); G.b = lerp(G.b, 0, 1 - Math.exp(-dt * 3)); G.bV = 0; G.plantTarget = u < 1 ? 1 : 0;
    if (G.arrestT > 2.1) {
      G.state = 'walk'; G.b = G.bV = G.latV = 0; placeFeet();
      if (race) notify(race, G.timer, 'Recovered');
    }
  } else if (G.state === 'fall') {
    G.fallT += dt; G.lat += G.slipDir * 6 * dt;
    if (G.fallT > 1.4) respawn(race ? recoverRush(G) : CHECKPOINTS[G.cp]);
  }
  if (G.state !== 'walk' && G.state !== 'summit' && G.state !== 'finish') { // feet follow the body while sliding
    for (let k = 0; k < 2; k++) { const f = footAt(G.s + (k ? 0.25 : -0.25), G.lat + (k ? 0.12 : -0.12)); G.feet[k] = f; }
  }
  // look
  const bodyYaw = pathYaw(G.s);
  if (auto) {
    const [ty, tp] = lookOverride || director(G.t);
    const k = 1 - Math.exp(-dt * 1.6);
    G.lookYaw += (ty - G.lookYaw) * k; G.lookPitch += (tp - G.lookPitch) * k;
  } else {
    if (I.lookX || I.lookY) {
      // Take over at the current angle, without a snap back to the horizon.
      G.lookYaw = lerp(G.lookYaw, axeYaw(), G.glance) + I.lookX;
      G.lookPitch = clamp(lerp(G.lookPitch, -0.68, G.glance) + I.lookY, -1.55, 0.95);
      G.handoff = G.glance = 0;
      G.followAxe = false;
    } else if (G.handoff > 0) {
      const k = (1 - Math.exp(-dt * 2.6)) * G.handoff;
      G.lookYaw = lerp(G.lookYaw, 0, k);
      G.lookPitch = lerp(G.lookPitch, 0.09, k);
      G.handoff = Math.max(0, G.handoff - dt);
    }
  }
  if (auto || !G.plantTarget) G.followAxe = false;
  // A tap must leave the course in view. Settle into the brace only on a hold.
  const lookAtAxe = G.followAxe && (!race || (I.plantHeld && G.timer - race.axeStart > 0.48));
  G.glance = lerp(G.glance, lookAtAxe ? 1 : 0, 1 - Math.exp(-dt * (lookAtAxe ? 6 : 4)));
  G.yaw = bodyYaw + G.lookYaw;
  // camera bob spring
  G.bobV += (-G.bobY * 120 - G.bobV * 14) * dt; G.bobY += G.bobV * dt;
  G.rollKick *= Math.exp(-dt * 5); G.shake *= Math.exp(-dt * 6);
}

// ---------- render-side update ----------
const tmp = new THREE.Vector3();
function frame(dt) {
  const t = G.t;
  shared.uRush.value = G.rush ? 1 : 0;
  markers.group.visible = !!G.rush;
  if (G.rush) markers.update(G.s, t, G.wind.dir, G.wind.str);
  const x = crestX(G.s) + trenchC(G.s) + G.lat, z = -G.s;
  const gT = Math.max(heightAt(x, z), (G.feet[0].y + G.feet[1].y) * 0.5 - 0.05);
  G.gY = G.gY == null || Math.abs(gT - G.gY) > 3 ? gT : G.gY + (gT - G.gY) * Math.min(1, dt * 5);
  const ground = G.gY;
  const reach = clamp(ground + 1.59 - G.anchor.y - 0.85, 0.13, 0.46);
  const crouch = G.plant * reach + (G.state === 'slip' ? 0.35 : 0) + (G.state === 'arrest' ? 0.3 * (1 - smooth(0.3, 2, G.arrestT)) : 0);
  const sway = Math.sin(G.phase * Math.PI * 2) * 0.022;
  const eye = tmp.set(x + Math.cos(G.yaw) * sway, ground + 1.59 - crouch + G.bobY * 0.12 + Math.abs(Math.sin(G.phase * Math.PI * 2)) * 0.012, z - Math.sin(G.yaw) * sway);
  camera.position.copy(eye); if (window.__camOff) camera.position.add(window.__camOff);
  const gust = G.wind.str;
  const shakeN = (G.shake + gust * 0.08) * 0.02;
  const pitch = lerp(G.lookPitch, -0.68, G.glance);
  const yaw = lerp(G.lookYaw, axeYaw(), G.glance);
  // Frame the next gate on winding sections, including in portrait.
  const ahead = G.rush ? pathYaw(G.s + 3.5) : pathYaw(G.s);
  camera.rotation.set(
    pitch + G.bobY * 0.05 + (Math.random() - 0.5) * shakeN,
    ahead + yaw + (Math.random() - 0.5) * shakeN,
    -G.b * 0.2 + G.rollKick + (G.state === 'fall' ? -G.slipDir * G.fallT * 0.8 : 0) + Math.sin(t * 7.3) * gust * 0.004);
  sky.position.copy(camera.position);
  // sun + shadow box follow the climber
  { const by = pathYaw(G.s), fx = -Math.sin(by), fz = -Math.cos(by); sun.target.position.set(eye.x + fx * 3, eye.y, eye.z + fz * 3); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 70); }
  world.band.update(G.s);
  if ((shadeClock -= dt) <= 0) {
    shadeClock = 0.08;
    sunlit = inShade(eye) ? 0 : 1;
  }
  shared.uSelfLit.value = lerp(shared.uSelfLit.value, sunlit, 1 - Math.exp(-dt*12));
  shared.uTime.value = t;
  body.arm.position.copy(camera.position);
  body.arm.rotation.set(0, pathYaw(G.s), 0, 'YXZ');
  // On a late arrest the player hauls back over the lip. Free the spike
  // before the contact goes beyond arm's reach on the return.
  const grip = G.plant * (1 - smooth(0.36, 0.78, Math.abs(G.lat - G.anchorLat)));
  body.updateArm(grip, G.phase, t, G.b, G.swing, pitch, grip > 0.001 ? G.anchor : null);
  body.updateLegs(eye, pathYaw(G.s), G.feet, crouch, yaw, G.b);
  shared.uSpike.value.set(G.anchor.x, G.anchor.y, G.anchor.z, smooth(0.82, 0.96, grip));
  G.feet.forEach((f, i) => shared.uFeet.value[i].set(f.x, f.y + 0.035, f.z - 0.04));
  weather.update(dt, camera, G.wind.dir, gust, t);
  const slipK = G.state === 'slip' ? clamp(G.slipT / 1.2, 0, 1) : G.state === 'fall' ? 1 : 0;
  const fu = post.final.uniforms;
  fu.uFrost.value += ((gust * 0.45 + slipK * 0.6) - fu.uFrost.value) * Math.min(1, dt * 3);
  fu.uSlip.value += (slipK - fu.uSlip.value) * Math.min(1, dt * 6);
  fu.uFade.value = Math.min(1, G.state === 'fall' && G.mode !== 'auto' ? smooth(0.4, 1.4, G.fallT) : Math.max(0, fu.uFade.value - dt * 1.5));
  audio.update({ gust, windSide: G.wind.dir * Math.cos(camera.rotation.y), exertion: G.ex,
    slip: slipK, altitude: smooth(0, SUMMIT_S, G.s), falling: G.state === 'fall' });
  if (G.rush) ui.update(G);
  hud.update({ alt: altitudeAt(G.s), b: G.b, gust, windDir: G.wind.dir, plant: G.plant, auto: G.mode === 'auto', state: G.state, timer: G.timer, summit: G.summitT >= 0 });
}

// ---------- loop ----------
let last = performance.now(), acc = 0, frames = 0, ftAvg = 16, tierClock = 0;
const STEP = 1 / 120;
function loop(now) {
  requestAnimationFrame(loop);
  if (document.hasFocus()) input.pollMenu();
  if (!texReady || ui.panel) { last = now; return; }
  let dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = Math.max(last, now); // rAF stamps can predate the last long task
  if (window.__areteFixedDt) dt = window.__areteFixedDt;
  acc += dt; let n = 0;
  while (acc >= STEP && n < 24) { sim(STEP); acc -= STEP; n++; }
  if (n >= 24) acc = 0;
  frame(dt);
  renderer.info.reset();
  post.render(scene, camera, G.t);
  frames++;
  ftAvg = ftAvg * 0.95 + dt * 1000 * 0.05; tierClock += dt;
  if (!lockTier && tierClock > 4 && ftAvg > 26 && tier !== TIERS.low) {
    tier = tier === TIERS.high ? TIERS.med : TIERS.low;
    tierClock = 0;
    post.tier = tier;
    post.scene.dispose();
    post.scene.samples = tier.msaa;
    if (sun.shadow.mapSize.x !== tier.shadow) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.set(tier.shadow, tier.shadow);
    }
    resize();
  }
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
  stats() { const r = renderer.info.render; return { bodyTris: body.triangles(), frameTris: r.triangles, calls: r.calls, fineChunks: world.band.fine.size, selfLit: +shared.uSelfLit.value.toFixed(2), msaa:post.scene.samples, width:post.scene.width, height:post.scene.height }; },
  hideTitle() { hud.title(false); }, showTitle() { hud.title(true); }, world, scene, camera, THREE, shared, post, body,
};
