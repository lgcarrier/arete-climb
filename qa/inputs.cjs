// node qa/inputs.cjs [url] with Playwright on NODE_PATH and Chrome installed.
// Real-time play, default quality, no simulation hooks. Chrome's output is muted.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://127.0.0.1:8630/';
const out = 'output/playwright/inputs';
const report = { url, errors: [], captures: {} };

async function session(browser, touch) {
  const viewport = touch ? { width: 390, height: 844 } : { width: 1280, height: 720 };
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  const cdp = await page.context().newCDPSession(page);
  let audio;
  for (const name of ['contextCreated', 'contextChanged']) {
    cdp.on('WebAudio.' + name, ({ context }) => { audio = context.contextState; });
  }
  await cdp.send('WebAudio.enable');
  // Tap the final compressor without changing the path to the destination.
  await page.addInitScript(() => {
    // Count contacts at source start so the wind alone cannot pass the test.
    window.contacts = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      if (duration === 0.5) {
        const { t, foot } = ARETE.G;
        contacts.push({ t, foot, bank: this.buffer.duration, offset });
      }
      return start.apply(this, arguments);
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...args) {
      if (to === this.context.destination) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        window.level = () => {
          const data = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(data);
          return Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
        };
      }
      return connect.call(this, to, ...args);
    };
  });
  page.on('pageerror', e => report.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) report.errors.push([r.status(), r.url()]); });
  page.on('requestfailed', r => report.errors.push([r.failure().errorText, r.url()]));
  await page.goto(url);
  assert.deepEqual(report.errors, []);
  await page.waitForFunction(() => window.ARETE?.ready && ARETE.frames >= 3);
  const capture = async name => {
    const state = await page.evaluate(() => {
      const { s, t, mode, state, plant, hudOn } = ARETE.G;
      const { width, height } = ARETE.post.scene;
      return { s, t, mode, state, plant, hudOn, rms:window.level?.(), pitch: ARETE.camera.rotation.x,
        buffer: [width, height], tier: ARETE.tier(), frame: ARETE.frames };
    });
    report.captures[name] = { ...state, audio };
    await page.screenshot({ path: out + '/' + name + '.png' });
  };
  const pressPad = async name => {
    const rect = await page.locator('[data-pad=' + name + ']').boundingBox();
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  };
  const releasePad = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const prefix = touch ? 'touch' : 'keyboard';
  await capture(prefix + '-intro');
  assert.equal(await page.evaluate(() => contacts.length), 0);
  const start = await page.evaluate(() => ARETE.G.s);
  if (touch) {
    await page.touchscreen.tap(190, 320);
    await page.locator('[data-pad=fwd]').waitFor();
    await pressPad('fwd');
  } else {
    await page.keyboard.down('w');
    await page.keyboard.press('h');
    assert(await page.evaluate(() => document.body.classList.contains('nohud')));
  }
  await page.waitForFunction(s => ARETE.G.mode === 'play' && ARETE.G.s > s + 0.8, start);
  if (touch) await releasePad();
  else await page.keyboard.up('w');
  await page.waitForFunction(() => !ARETE.G.stepping && getComputedStyle(document.querySelector('#title')).opacity === '0');
  await capture(prefix + '-walk');
  if (touch) await pressPad('axe');
  else await page.keyboard.down('Space');
  const { s, t } = await page.evaluate(() => ARETE.G);
  await page.waitForFunction(t => ARETE.G.t > t + 1.15, t);
  assert(await page.evaluate(s => ARETE.G.plant > 0.95 && ARETE.G.s === s, s));
  await capture(prefix + '-hold');
  const hits = await page.evaluate(() => contacts);
  const boots = hits.filter(hit => hit.bank === 7);
  assert(boots.length >= 2 && boots.every((hit,i) => !i || hit.foot !== boots[i-1].foot));
  assert.equal(hits.filter(hit => hit.bank === 4).length, 1);
  report.captures[prefix + '-hold'].contacts = hits;
  assert.equal(audio, 'running');
  const hold = report.captures[prefix + '-hold'];
  assert(hold.pitch < -0.55 && hold.rms > 0 && hold.rms < 1);
  if (touch) await releasePad();
  else await page.keyboard.up('Space');
  await page.waitForFunction(() => ARETE.G.plant < 0.03);
  await capture(prefix + '-release');
  if (!touch) {
    await page.keyboard.press('h');
    assert(await page.evaluate(() => !document.body.classList.contains('nohud')));
    for (const value of ['1', '0']) {
      await page.keyboard.press('m');
      assert.equal(await page.evaluate(() => localStorage.getItem('arete-muted')), value);
      await page.waitForFunction(muted => muted ? level() < 1e-5 : level() > 1e-4, value === '1');
    }
    await page.keyboard.press('r');
    await page.waitForFunction(() => ARETE.G.s === 0 && ARETE.G.state === 'walk' && ARETE.ready);
    await capture('keyboard-restart');
    await page.keyboard.press('p');
    await page.waitForFunction(() => ARETE.G.mode === 'auto' && ARETE.G.s > 0);
    await page.keyboard.press('p');
    await page.keyboard.down('Space');
    await page.waitForFunction(() => ARETE.G.glance > 0.85);
    const point = await page.evaluate(() => ARETE.G.anchor.toArray());
    await page.mouse.move(400, 250);
    await page.mouse.down();
    await page.mouse.move(495, 282, {steps: 5});
    await page.mouse.up();
    await page.waitForFunction(() => !ARETE.G.glance);
    assert.deepEqual(await page.evaluate(() => ARETE.G.anchor.toArray()), point);
    await capture('keyboard-look');
    await page.keyboard.up('Space');
  }
  assert(await page.locator('#fallback').isHidden());
  await page.close();
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist'] });
  report.browser = browser.version();
  try {
    await session(browser, false);
    await session(browser, true);
    assert.deepEqual(report.errors, []);
    report.passed = true;
    console.log('Keyboard and touch passed. See ' + out + '/live.json');
  } catch (error) {
    report.failure = String(error);
    throw error;
  } finally {
    fs.writeFileSync(out + '/live.json', JSON.stringify(report, null, 2));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
