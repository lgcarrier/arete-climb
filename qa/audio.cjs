// Serve the repo locally and run with Playwright on NODE_PATH. Only the
// browser's Web Audio destination is measured. No output device or mic needed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const url = new URL('audio-check.html', process.argv[2] || 'http://127.0.0.1:8630/');
    await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<button>Start</button>' }));
    await page.goto(url.href);
    await page.evaluate(async () => {
      const { AlpineAudio } = await import('./src/audio.js');
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(node, ...rest) {
        if (node === this.context.destination) window.output = this;
        return connect.call(this, node, ...rest);
      };
      window.game = new AlpineAudio();
      if (game.ctx) throw Error('Audio before gesture');
      document.querySelector('button').onclick = () => game.start();
    });
    await page.click('button');
    const report = await page.evaluate(async () => {
      const { ctx } = game;
      const check = (ok, label) => { if (!ok) throw Error(label); };
      const db = v => Math.round(200 * Math.log10(Math.max(1e-7, v))) / 10;
      const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
      async function waitForState(state) {
        for (let i = 0; i < 80 && ctx.state !== state; i++) await delay(25);
        check(ctx.state === state, 'Expected audio ' + state + ', got ' + ctx.state);
      }
      const report = { rate: ctx.sampleRate, bytesDecoded: 0, banks: {}, levels: {} };
      await Promise.all(Object.values(game.ready));
      check(game.audible, 'Audio did not start');
      const lengths = {steps:7, ice:4, wind:15, breath:7.5};
      for (const [name, length] of Object.entries(lengths)) {
        const b = game.bank[name];
        check(Math.abs(b.duration - length) < .001, name + ' length');
        report.bytesDecoded += b.length * b.numberOfChannels * 4;
        let peak = 0, dc = 0;
        for (let c = 0; c < b.numberOfChannels; c++) {
          const x = b.getChannelData(c);
          let sum = 0;
          for (const v of x) { peak = Math.max(peak, Math.abs(v)); sum += v; }
          dc = Math.max(dc, Math.abs(sum / x.length));
          if (name === 'wind') check(Math.abs(x.at(-1) - x[0]) < 0.012, 'Loop discontinuity');
        }
        check(peak < 1 && peak > .02 && dc < .001, name + ' peak/DC');
        report.banks[name] = { channels:b.numberOfChannels, peakDBFS: db(peak), dc };
      }
      for (const [source, start, count] of [[game.packed,0,8],[game.powder,8,6],[game.strike,0,4],[game.breath,0,3]]) {
        let prev;
        for (let cycle = 0; cycle < 100; cycle++) {
          const group = new Set();
          for (let i = 0; i < count; i++) {
            const slot = source();
            check(slot !== prev && slot >= start && slot < start + count, 'Repeated or missing variation');
            group.add(slot);
            prev = slot;
          }
          check(group.size === count, 'Incomplete rotation');
        }
      }
      // Tap the actual compressor output. Overlapping windows cover scheduling
      // jitter. Accumulate only the new frames since the previous reading.
      const channels = ctx.createChannelSplitter(2);
      window.output.connect(channels);
      const taps = [0, 1].map(i => {
        const node = ctx.createAnalyser();
        node.fftSize = 8192;
        channels.connect(node, i);
        return node;
      });
      const samples = new Float32Array(taps[0].fftSize);
      const measure = async (name, duration) => {
        let peak = 0, power = 0, n = 0;
        let prev = ctx.currentTime;
        const end = prev + duration/1000;
        while (prev < end) {
          await delay(30);
          const t = ctx.currentTime;
          const count = Math.round((t-prev)*ctx.sampleRate);
          check(count > 0 && count <= samples.length, 'Audio clock stalled or measurement overrun');
          for (const node of taps) {
            node.getFloatTimeDomainData(samples);
            for (let i = samples.length - count; i < samples.length; i++) {
              const v = samples[i];
              peak = Math.max(peak, Math.abs(v));
              power += v*v;
              n++;
            }
          }
          prev = t;
        }
        const rms = Math.sqrt(power/n);
        check(peak < .98 && (name === 'mute' ? peak < .00001 : rms > .0001), name + ' level ' + peak);
        report.levels[name] = { peakDBFS: db(peak), rmsDBFS: db(rms) };
        return rms;
      };
      const calm = {gust:0, windSide:1, exertion:0, altitude:0, slip:0, falling:false};
      game.nextBreath = Infinity;
      game.update(calm);
      await delay(600);
      const bed = await measure('calm', 600);
      for (const [name,foot,track] of [['packed',0,.9],['powder',1,.05]]) {
        game.step(foot, track);
        check(await measure(name,560) > bed*1.5, 'Boot buried by wind');
      }
      game.update({ ...calm, gust:1.7 });
      await delay(650);
      const gust = await measure('gust', 450);
      check(gust > bed && game.pan.pan.value < -.25, 'Gust intensity/direction');
      game.nextBreath = 0;
      game.update({...calm, gust:1.7, windSide:-1, exertion:1, altitude:1});
      const breathing = game.active.get('breath').source;
      check(game.nextBreath - ctx.currentTime > 2.5/breathing.playbackRate.value, 'Breath overlap');
      game.slide(-1);
      await measure('skid', 490);
      check(game.pan.pan.value > .25, 'Wind did not turn');
      game.step(1,1);
      game.axe(1.3);
      check(!game.active.has('slide') && game.active.size === 3, 'Self-arrest');
      check(await measure('combined', 600) > gust, 'Contacts lost under gust');
      game.toggleMute();
      await delay(280);
      game.axe();
      game.step(0,1);
      await measure('mute', 400);
      check(!game.active.size && localStorage.getItem('arete-muted') === '1', 'Muted events');
      game.toggleMute();
      game.update(calm);
      await measure('unmute',500);
      game.slide(1);
      await ctx.suspend();
      await delay(60);
      game.axe();
      check(!game.active.size, 'Stale sounds during suspension');
      game.start();
      await waitForState('running');
      check(game.audible && !game.active.size, 'Interrupted events on resume');
      game.slide(1);
      game.reset();
      check(!game.active.size, 'Stale slide on restart');
      // Model a late touchend following loss of focus, then return to play.
      game.slide(1);
      Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('touchend'));
      await waitForState('suspended');
      check(ctx.state === 'suspended' && !game.active.size, 'Blur or late touch was mishandled');
      delete document.hasFocus;
      window.dispatchEvent(new Event('focus'));
      await waitForState('running');
      check(game.audible, 'No sound after focus, ' + [ctx.state, game.paused, document.hidden, document.hasFocus()]);
      check(!game.active.size, 'Focus replayed a stale sound');
      // Storage access can be blocked even when audio works.
      Object.defineProperty(window, 'localStorage', { get() { throw Error('Storage disabled'); } });
      game.toggleMute();
      check(game.muted, 'Mute requires storage');
      game.toggleMute();
      const steps = game.bank.steps;
      game.bank.steps = null;
      game.step(0,1);
      game.reset();
      game.bank.steps = steps;
      await delay(50);
      check(!game.active.size, 'Queued contact survived restart');
      return report;
    });
    assert.deepEqual(errors, []);
    fs.mkdirSync('output/audio',{recursive:true});
    fs.writeFileSync('output/audio/measurements.json', JSON.stringify(report,null,2));
    console.log(report);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
