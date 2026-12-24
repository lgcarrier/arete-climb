// Race rules. All deadlines are on the active 120 Hz race clock.
// No random calls, DOM reads or rendering-dependent physics.
import { START, FINISH, SPLIT, FORKS, terrainAt } from './course.js';
import { crestW, trenchC } from './world.js';
import { lerp, smooth } from './noise.js';

const RECORD = 'arete.first-light.v1';
export const MEDALS = [['diamond', 58], ['gold', 70], ['silver', 85], ['bronze', Infinity]];
export const medalFor = seconds => MEDALS.find(([, limit]) => seconds <= limit)[0];
export const WARNING = 2, CATCH = 0.23, IMPACT = 0.16;
export const SHELTER = 0.34;
const PINS = [START, 55, SPLIT, 85];

// The saved split and total always refer to one and the same run.
let sessionBest = null;
export function readBest() {
  try {
    const b = JSON.parse(localStorage.getItem(RECORD));
    if (b && Number.isFinite(b.time) && Number.isFinite(b.split) && b.time > b.split && b.split > 0 &&
        (!sessionBest || b.time < sessionBest.time)) sessionBest = b;
  } catch { /* Storage may be unavailable. */ }
  return sessionBest;
}

export function newRace() {
  return {
    paused: false, best: readBest(), split: 0, pin: START, medal: '', record: false,
    ticks: 0, speed: 0, momentum: 0, surface: 'packed', landing: 0, side: 0,
    axeStart: 0, bufferedUntil: 0,
    slips: 0, falls: 0, perfects: 0, saves: 0,
    windIndex: 0, windStart: null, untilGust: Infinity, sheltered: false,
    caught: false, gripUntil: 0, boostUntil: 0, notice: '', noticeUntil: 0,
  };
}

export function notify(r, now, message, seconds = 1.25) {
  r.notice = message;
  r.noticeUntil = now + seconds;
}

export function updateWind(g, dt) {
  const r = g.rush;
  g.timer = ++r.ticks * dt;
  const fork = FORKS[r.windIndex];
  g.wind.str = 0;
  r.sheltered = false;
  r.untilGust = Infinity;
  if (!fork) return;
  g.wind.dir = -fork.shelter;
  if (g.s < fork.start) return;
  r.sheltered = g.lat * fork.shelter > SHELTER && g.s < fork.end;
  if (r.windStart === null && g.s >= fork.warning) {
    r.windStart = g.timer + WARNING;
    r.caught = false;
  }
  if (r.windStart === null) return;
  const elapsed = g.timer - r.windStart;
  r.untilGust = -elapsed;
  // Spindrift and sound build before the actual push hits.
  g.wind.str = elapsed < 0 ? smooth(-WARNING, 0, elapsed) * 0.47
    : lerp(0.47, fork.strength, smooth(0, 0.42, elapsed)) * smooth(2.85, 1.15, elapsed);
  if (elapsed > 2.85) {
    if (r.sheltered && g.state === 'walk') {
      notify(r, g.timer, fork.shelter === 1 ? '← Back to the track' : 'Back to the track →');
    }
    r.windIndex++;
    r.windStart = null;
    r.untilGust = Infinity;
    r.caught = false;
  }
}

export function catchWindow(r) {
  return !r.sheltered && !r.caught && Math.abs(r.untilGust - IMPACT) <= CATCH;
}

// Called at spike contact, never on keydown. A plant can only catch a
// particular gust once. A regular placement trades pace for stability.
export function resolvePlant(g) {
  const r = g.rush;
  if (g.state !== 'walk') return;
  g.latV *= 0.08;
  g.b *= 0.34;
  if (!r.caught && !r.sheltered && Math.abs(r.untilGust) <= CATCH) {
    r.caught = true;
    r.perfects++;
    r.momentum = 1;
    r.boostUntil = g.timer + 3.4;
    g.plantHold = 0.08;
    notify(r, g.timer, 'Perfect plant');
  } else {
    r.momentum *= 0.52;
    r.gripUntil = g.timer + 1.1;
    notify(r, g.timer, 'Axe set', 0.65);
  }
}

export function balanceRush(g, input, dt, anchored) {
  const r = g.rush;
  const { ice, powder } = terrainAt(g.s, g.lat);
  r.surface = ice > 0.5 ? 'ice' : powder > 0.5 ? 'powder' : 'packed';
  const push = input.fwd && !anchored;
  const target = push ? 1 - 0.7 * powder : 0;
  const response = anchored ? 3.5 : push ? 0.79 : 2.15;
  r.momentum = lerp(r.momentum, target, 1 - Math.exp(-dt * response));
  r.speed = anchored ? 0 : (0.61 + r.momentum * 0.46) * (1 - 0.24 * powder + 0.11 * ice)
    * (r.boostUntil > g.timer ? 1.19 : 1);
  g.ex = lerp(g.ex, r.momentum, 1 - Math.exp(-dt * 0.6));

  // Ice carries sideways velocity through a turn. The first glaze slopes
  // right: ease off before the crossing or steer back against the drift.
  const gust = r.untilGust < 0 && !r.caught ? g.wind.dir * g.wind.str : 0;
  const pressure = gust * (r.sheltered ? 0.045 : 1) * (0.53 + 0.47 * r.momentum);
  const skid = g.s < SPLIT ? ice * r.momentum ** 2 * 0.41 : 0;
  const grip = anchored || g.timer < r.gripUntil;
  const aim = 0.91 * input.steer + pressure * 0.75 + skid;
  const drag = 6.8 + 2.5 * powder - 4.9 * ice;
  g.latV = grip ? 0 : lerp(g.latV, aim, 1 - Math.exp(-dt * drag));
  g.lat += g.latV * dt;
  const offset = trenchC(g.s);
  const edge = g.lat + offset;
  const limit = Math.min(1.23, crestW(g.s) - 0.12);
  // Offset on the gauge is relative to the actual drop on each side.
  r.side = g.lat / (limit - Math.sign(g.lat) * offset);
  const shelter = FORKS[r.windIndex]?.shelter || 0;
  r.shelterStart = SHELTER / (limit - shelter * offset);
  const lean = 0.51 * input.steer + 0.89 * pressure + 0.38 * edge / limit + skid;
  g.b = lerp(g.b, grip ? 0 : lean, 1 - Math.exp(-dt * 4.8));
  return !grip && (Math.abs(g.b) > 1 || Math.abs(edge) > limit);
}

export function recoverRush(g) {
  const r = g.rush;
  r.falls++;
  r.windIndex = FORKS.filter(f => f.end < r.pin).length;
  r.windStart = null;
  r.caught = false;
  r.gripUntil = r.boostUntil = r.bufferedUntil = r.side = 0;
  notify(r, g.timer, 'Back on the ridge');
  return r.pin;
}

export function checkRace(g) {
  const r = g.rush;
  for (const pin of PINS) if (g.s >= pin && pin > r.pin) r.pin = pin;
  if (!r.split && g.s >= SPLIT) r.split = g.timer;
  if (g.s < FINISH - 1e-6) return;
  g.s = FINISH;
  g.state = 'finish';
  g.stepping = false;
  g.plantTarget = g.plantHold = g.impact = 0;
  r.speed = 0;
  g.ex = 0;
  r.medal = medalFor(g.timer);
  r.previous = r.best;
  r.record = !r.best || g.timer < r.best.time;
  if (r.record) {
    r.best = sessionBest = { time: g.timer, split: r.split, clean: !r.slips };
    try { localStorage.setItem(RECORD, JSON.stringify(r.best)); } catch { /* Session best. */ }
  }
}
