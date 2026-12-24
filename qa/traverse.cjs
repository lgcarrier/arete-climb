// Run with Playwright on Node's module path and a local static server:
// node qa/traverse.cjs http://127.0.0.1:8630/
// Accelerated keyboard regression. Rendering and sound are tested separately.
const { chromium } = require('playwright');

async function traverse() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      // Skip render scheduling and audio playback during the accelerated run.
      window.requestAnimationFrame = () => 0;
      window.AudioContext = window.webkitAudioContext = undefined;
    });
    await page.route('**/src/main.js*', async route => {
      const response = await route.fetch();
      const body = await response.text() + '\nwindow.runTick = () => sim(STEP);';
      await route.fulfill({ response, body });
    });
    const url = new URL(process.argv[2] || 'http://127.0.0.1:8630/');
    url.searchParams.set('q', 'low');
    await page.goto(url.href);
    if (errors.length) throw new Error(errors.join('\n'));
    const summary = await page.evaluate(() => {
      const { G } = window.ARETE;
      const start = G.s, seed = 62449;
      let rng = seed;
      Math.random = () => ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296);
      const check = (ok, label) => {
        if (!ok) throw new Error(`${label} at t=${G.t.toFixed(2)} s=${G.s.toFixed(2)} state=${G.state} cp=${G.cp}`);
      };
      const held = new Set();
      const key = (k, down) => {
        if (held.has(k) === down) return;
        if (down) held.add(k);
        else held.delete(k);
        const code = k === ' ' ? 'Space' : 'Key' + k.toUpperCase();
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k, code }));
      };
      const tap = k => { key(k, true); key(k, false); };
      const belays = new Set();
      let ticks = 0, gusts = 0;
      function advance(count) {
        for (let i = 0; i < count; i++) {
          const calm = G.wind.dur === 0;
          window.runTick();
          if (calm && G.wind.dur > 0) gusts++;
          if (G.cp) belays.add(G.cp);
          check(++ticks < 1800 * 120, 'timeout');
          check(G.mode === 'play', 'lost player control');
          check(Number.isFinite(G.s + G.lat + G.b + G.feet[0].y + G.feet[1].y +
            G.feet[0].pitch + G.feet[1].pitch), 'invalid pose');
        }
      }
      function until(state, seconds) {
        for (let i = 0; G.state !== state && i < seconds * 120; i++) advance(1);
        check(G.state === state, 'expected ' + state);
      }
      function slip() {
        key('d', true);
        until('slip', 5);
        key('d', false);
      }
      function climb(stop) {
        key('w', true);
        while (!stop()) {
          check(G.state === 'walk', 'unexpected slip');
          // Steer at 10 Hz using only key presses. Read the balance and wind,
          // never write the player state or disable the consequences of a slip.
          const lean = 3 * G.b + G.bV + 1.6 * G.lat + 0.6 * G.wind.str * G.wind.dir;
          key('a', lean > 0.22);
          key('d', lean < -0.22);
          advance(12);
        }
        for (const k of ['w', 'a', 'd']) key(k, false);
      }

      check(G.mode === 'auto', 'expected demo');
      key('w', true);
      advance(4);
      key('w', false);
      advance(120);
      check(G.s > start && !G.stepping, 'first step');
      key(' ', true);
      advance(150);
      check(G.plant > 0.9, 'axe hold');
      const anchor = G.anchor.clone();
      check(Math.abs(anchor.y - window.ARETE.heightAt(anchor.x, anchor.z)) < 0.001, 'axe contact');
      const stopped = G.s;
      key('w', true);
      advance(60);
      key('w', false);
      check(G.s === stopped && G.anchor.equals(anchor), 'sliding anchor');
      key(' ', false);
      advance(120);
      check(G.plant < 0.1, 'axe release');
      slip();
      advance(48);
      tap('e');
      until('arrest', 1);
      until('walk', 3);
      check(Math.abs(G.lat) < 0.05, 'arrest did not recover');

      tap('r');
      const base = G.s;
      check(base === 0 && G.cp === 0, 'base restart');
      climb(() => G.s >= 105);
      tap('e');
      advance(4);
      tap('r');
      check(G.cp === 1 && G.s === 100 && !G.plant && !G.impact && !G.swing, 'belay restart');
      climb(() => G.s >= 102);
      slip();
      until('fall', 3);
      until('walk', 2);
      check(G.cp === 1 && G.s === 100, 'fall recovery');
      climb(() => G.state === 'summit');
      check(G.s >= 619.7 && G.summitT >= 0 && belays.size === 5, 'summit');
      const summit = G.s;
      tap('r');
      check(G.state === 'walk' && G.s === start && G.cp === 0 && G.summitT < 0, 'new ascent');
      check(G.timer === 0 && G.ex === 0, 'stale timer or exhaustion');
      tap('r');
      check(G.s === base, 'stale belay');
      return { seed, start, base, summit, belays: [...belays], gusts, ticks, simulatedSeconds: ticks / 120 };
    });
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(JSON.stringify(summary));
  } finally {
    await browser.close();
  }
}

traverse().catch(error => { console.error(error); process.exitCode = 1; });
