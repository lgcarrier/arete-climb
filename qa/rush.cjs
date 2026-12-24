// node qa/rush.cjs http://127.0.0.1:8630/ with Playwright on NODE_PATH.
// Drive the real 120 Hz simulation. No rendering, audio or player state overrides.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

function race(previousBest) {
  const { G } = window.ARETE;
  const check = (ok, message) => {
    if (!ok) throw Error(`${message} at ${G.s.toFixed(2)} m, ${G.timer.toFixed(3)} s (${G.state})`);
  };
  function key(key, down) {
    const code = key === ' ' ? 'Space' : key === 'Escape' ? key : 'Key' + key.toUpperCase();
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key, code }));
  }
  const tap = k => { key(k, true); key(k, false); };
  function advance(n) {
    const start = G.timer, stopped = G.rush.paused || G.state === 'finish';
    for (let i = 0; i < n; i++) window.runTick();
    check(G.mode === 'rush', 'left race');
    check(Math.abs(G.timer - start - (stopped ? 0 : n / 120)) < 0.0001, 'clock drift');
  }
  function until(state, seconds) {
    for (let i = 0; i < seconds * 120 && G.state !== state; i++) advance(1);
    check(G.state === state, 'expected ' + state);
  }
  function fresh() {
    check(G.mode === 'rush' && G.state === 'walk' && G.s === 40 && !G.timer && !G.t, 'start');
    const r = G.rush;
    check(!r.paused && !(r.split > 0) && [r.slips, r.falls, r.saves, r.perfects].every(n => n === 0), 'stale race');
  }
  function slip() {
    key('d', true); until('slip', 12); key('d', false);
    check(G.rush.slips === 1, 'slide count');
  }
  function finish(lines) {
    const pb = G.rush.best;
    const sheltered = [false, false], planted = [false, false];
    let steer = 0, drift = 0;
    function turn(next) {
      if (next === steer) return;
      if (steer) key(steer < 0 ? 'a' : 'd', false);
      if (next) key(next < 0 ? 'a' : 'd', true);
      steer = next;
    }
    // Read the route and gust warning at 10 Hz. Predict lateral drift on ice.
    function guide() {
      const { s, lat, latV, rush: r } = G;
      const fork = s >= 48 && s < 59 ? 0 : s >= 82 && s < 95 ? 1 : -1;
      const target = lines[fork] || 0;
      const error = target - lat - 0.22 * latV;
      turn(Math.abs(error) < 0.055 ? 0 : Math.sign(error));
      if (s >= 63 && s <= 67) drift = Math.max(drift, Math.abs(lat));
      if (fork < 0) return;
      if (r.untilGust <= 0 && r.untilGust > -1 && r.sheltered) sheltered[fork] = true;
      if (!target && !planted[fork] && r.untilGust <= 0.21 && r.untilGust > 0) {
        tap('e');
        planted[fork] = true;
      }
    }
    key('w', true);
    for (let i = 0; i < 180 * 120 && G.state !== 'finish'; i++) {
      if (lines && i % 12 === 0) guide();
      if (lines) check(G.state === 'walk', 'slipped off chosen line');
      if (G.state === 'slip') { advance(36); tap('e'); until('arrest', 1); }
      advance(1);
      check(G.rush.momentum >= 0 && G.rush.momentum <= 1 && typeof G.rush.surface === 'string', 'pace or surface');
    }
    turn(0);
    key('w', false);
    const { medal, split, best, slips, saves, falls, perfects, record } = G.rush;
    check(G.state === 'finish' && G.s >= 100 && split > 0 && split < G.timer, 'finish or split');
    check(!falls && slips === saves && ['diamond', 'gold', 'silver', 'bronze'].includes(medal), 'results');
    if (lines) {
      check(!slips && drift < 0.2, 'unclean ice crossing');
      check(lines.every((x, i) => sheltered[i] === !!x && planted[i] === !x), 'wrong fork');
      check(perfects === lines.filter(x => !x).length, 'missed perfect catch');
    }
    const time = G.timer;
    const improved = !pb || time < pb.time;
    check(record === improved && best.time === (improved ? time : pb.time), 'personal best');
    check(best.split === (improved ? split : pb.split) && best.clean === (improved ? !slips : pb.clean), 'best metadata');
    advance(240);
    return { time, split, medal, slips, perfects, record, best: best.time };
  }

  check(G.mode === 'auto', 'expected intro');
  for (let i = 0; i < 360; i++) window.runTick();
  document.querySelector('#start-rush').click();
  fresh();
  if (previousBest != null) {
    check(G.rush.best?.time === previousBest, 'best after reload');
    // Force a slower run after reload. It must retain the original record.
    key(' ', true); advance(240);
    const at = G.s;
    advance(Math.ceil(previousBest * 120));
    check(G.s === at, 'held axe drift');
    key(' ', false);
    return finish();
  }

  advance(240);
  check(G.s > 40, 'automatic walking');
  for (const pause of ['Escape', 'p']) {
    const at = G.s;
    tap(pause); advance(240);
    check(G.rush.paused && G.s === at, 'pause');
    tap('p'); check(!G.rush.paused, 'resume');
  }
  slip(); advance(36); tap(' '); until('arrest', 1); until('walk', 5);
  check(G.rush.saves === 1 && !G.rush.falls, 'self-arrest');
  tap('r'); fresh();
  advance(360); slip();
  const from = G.s, before = G.timer;
  until('fall', 4); until('walk', 5);
  check(G.rush.falls === 1 && G.s >= 40 && G.s < from && G.timer > before, 'fall recovery');
  tap('r'); fresh();
  const result = finish();
  tap('r'); fresh();
  const retry = finish();
  check(result.time === retry.time && result.split === retry.split && result.medal === retry.medal, 'inconsistent retry');
  const route = lines => { tap('r'); fresh(); return finish(lines); };
  const safe = route([0.51, -0.51]);
  const fastFirst = route([0, -0.51]);
  const fastLast = route([0.51, 0]);
  const fast = route([0, 0]);
  check(fast.record && fast.medal === 'diamond' && safe.medal === 'silver', 'fast and safe medals');
  for (const mixed of [fastFirst, fastLast]) {
    check(mixed.medal === 'gold' && fast.time < mixed.time && mixed.time < safe.time, 'mixed route ranking');
  }
  return { straight: result, safe, fastFirst, fastLast, fast };
}

async function run() {
  const url = new URL(process.argv[2] || 'http://127.0.0.1:8630/');
  assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'use a local server');
  url.searchParams.set('q', 'low');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.requestAnimationFrame = () => 0;
      window.AudioContext = window.webkitAudioContext = undefined;
    });
    await page.route('**/*', async route => {
      const resource = new URL(route.request().url());
      if (resource.origin !== url.origin) return route.abort();
      if (!resource.pathname.endsWith('/src/main.js')) return route.continue();
      const response = await route.fetch({ maxRedirects: 0 });
      const body = await response.text() + '\nwindow.runTick = () => sim(STEP);';
      await route.fulfill({ response, body });
    });
    await page.goto(url.href);
    const first = await page.evaluate(race, null);
    await page.reload();
    const slower = await page.evaluate(race, first.fast.best);
    assert(slower.time > first.fast.time && !slower.record);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ first, slower }));
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
