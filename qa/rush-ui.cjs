// Rendered Chrome regression for mode changes, focus, touch and retries.
// Accelerate the frame clock on long approaches. All actions go through Input.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const url = new URL(process.argv[2] || 'http://127.0.0.1:8630/');
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'use a local server');
const out = 'output/playwright/rush-ui';

async function session(browser, name, width, height) {
  const touch = name !== 'desktop';
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const cdp = await page.context().newCDPSession(page);
  let audio;
  for (const event of ['contextCreated', 'contextChanged']) {
    cdp.on('WebAudio.' + event, ({ context }) => { audio = context.contextState; });
  }
  await cdp.send('WebAudio.enable');
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async label => {
    await page.waitForTimeout(160);
    await page.screenshot({ path: out + '/' + name + '-' + label + '.png' });
  };
  const click = s => touch ? page.tap(s) : page.click(s);
  const hold = async key => {
    if (!touch) return page.keyboard.down(key);
    const id = { w:'fwd', Space:'axe', d:'right' }[key];
    const pad = page.locator('[data-pad=' + id + ']');
    await pad.waitFor();
    const r = await pad.boundingBox();
    const point = { x:r.x + r.width / 2, y:r.y + r.height / 2 };
    return cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[point] });
  };
  const release = key => touch ? cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }) : page.keyboard.up(key);
  await page.addInitScript(() => { window.__areteFixedDt = 1 / 240; });
  await page.goto(url.href);
  await page.waitForFunction(() => window.ARETE?.ready && ARETE.frames > 3);
  await shot('menu');
  await click('[data-action=controls]');
  await shot('controls');
  await page.keyboard.press('Escape');
  if (touch) await click('#start-rush');
  else await page.keyboard.press('Enter');
  await page.waitForFunction(() => ARETE.G.rush && ARETE.shared.uRush.value === 1);
  await shot('start');
  await hold('w');
  await page.evaluate(() => { window.__areteFixedDt = 0.1; });
  await page.waitForFunction(() => ARETE.G.rush.untilGust <= 0.48);
  await page.evaluate(() => { window.__areteFixedDt = 0.005; });
  await release('w');
  await page.waitForFunction(() => ARETE.G.rush.untilGust < 0.31);
  await shot('gust');
  await hold('Space');
  await page.waitForFunction(() => ARETE.G.rush.perfects === 1, null, { timeout:4000 });
  await release('Space');
  await shot('perfect');
  assert.equal(await page.evaluate(() => ARETE.G.glance), 0);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const paused = await page.evaluate(() => ARETE.G.timer);
  await shot('paused');
  assert.equal(await page.evaluate(() => ARETE.G.timer), paused);
  assert.equal(audio, 'suspended');
  await click('#leave');
  await click('#free-climb');
  await page.waitForFunction(() => ARETE.G.mode === 'play' && !ARETE.shared.uRush.value);
  await shot('free');
  assert.equal(audio, 'running');
  assert(await page.locator('#race').isHidden());
  await click('#play-tools [data-action=pause]');
  await click('#leave');
  await click('#start-rush');
  await page.evaluate(() => { window.__areteFixedDt = 1 / 24; });
  await hold('Space');
  await page.waitForFunction(() => ARETE.G.glance > 0.95);
  await shot('brace');
  await release('Space');
  await click('#retry');
  await page.evaluate(() => { window.__areteFixedDt = 0.09; });
  await page.waitForFunction(() => ARETE.G.s >= 48);
  await hold('d');
  await page.waitForFunction(() => ARETE.G.rush.sheltered);
  await release('d');
  await shot('shelter');
  assert.equal(await page.evaluate(() => ARETE.G.state), 'walk');
  if (touch) await click('#retry');
  else await page.keyboard.press('r');
  await hold('w');
  // Step off to the right once on the ice and verify recovery beyond the start.
  await page.evaluate(() => {
    const g = ARETE.G;
    let steering = false;
    function arrest() {
      if (g.state === 'finish') return;
      const right = g.state === 'walk' && g.s >= 63 && !g.rush.falls;
      if (right !== steering) {
        window.dispatchEvent(new KeyboardEvent(right ? 'keydown' : 'keyup', { key:'d', code:'KeyD' }));
        steering = right;
      }
      if (g.state === 'slip' && (g.s < 60 || g.rush.falls)) {
        for (const type of ['keydown','keyup']) window.dispatchEvent(new KeyboardEvent(type,{ key:'e', code:'KeyE' }));
      }
      requestAnimationFrame(arrest);
    }
    arrest();
  });
  await page.waitForFunction(() => ARETE.G.rush.falls > 0);
  assert.equal(await page.evaluate(() => ARETE.G.rush.pin), 55);
  await page.waitForSelector('#result', { timeout:60000 });
  await release('w');
  await shot('score');
  assert(await page.locator('#pads').isHidden());
  await click('#result [data-action=rush]');
  await page.waitForFunction(() => ARETE.G.state === 'walk' && ARETE.G.timer < 2 && ARETE.G.rush.best);
  await shot('retry');
  assert.deepEqual(errors, []);
  await page.close();
  console.log(name + ' passed');
}

(async () => {
  fs.mkdirSync(out, { recursive:true });
  const browser = await chromium.launch({channel:'chrome', args:['--mute-audio','--ignore-gpu-blocklist']});
  try {
    await session(browser, 'desktop', 1366, 768);
    await session(browser, 'phone', 390, 844);
    await session(browser, 'wide', 844, 390);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
