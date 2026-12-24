// Local PCM banks. Each boot/axe occupies 0.5 s, a complete breath 2.5 s.
// The last two seconds of ice.wav are a continuous crampon skid.
const CONTACT = 0.5, BREATH = 2.5;

function variations(first, count) {
  const choices = Array.from({ length: count }, (_, i) => first + i);
  let left = 0, last = -1;
  return () => {
    if (!left) left = count;
    let i = Math.floor(Math.random() * left);
    if (choices[i] === last) i = (i + 1) % count;
    last = choices[i];
    choices[i] = choices[--left];
    choices[left] = last;
    return last;
  };
}

async function fetchBank(name) {
  try {
    const response = await fetch(new URL('../assets/audio/' + name + '.wav', import.meta.url));
    if (!response.ok) throw Error(String(response.status));
    return await response.arrayBuffer();
  } catch (err) {
    console.warn('Audio unavailable:', name, err);
    return null;
  }
}

export class AlpineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try { this.muted = localStorage.getItem('arete-muted') === '1'; } catch { /* Private browsing */ }
    this.bank = {};
    this.active = new Map();
    this.nextBreath = 0;
    this.generation = 0;
    this.packed = variations(0, 8);
    this.powder = variations(8, 6);
    this.strike = variations(0, 4);
    this.breath = variations(0, 3);
    this.AC = window.AudioContext || window.webkitAudioContext;
    if (this.AC) {
      // Fetch during the demo, but leave the output device closed until interaction.
      this.files = ['steps', 'ice', 'wind', 'breath'].map(name => [name, fetchBank(name)]);
    }
  }

  start() {
    if (this.gamePaused || !this.AC || document.hidden || !document.hasFocus()) return;
    if (!this.ctx) {
      try { this.ctx = new this.AC({ latencyHint: 'interactive' }); }
      catch { this.AC = null; return; }

      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 3;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.14;
      this.master.connect(limiter).connect(ctx.destination);

      this.wind = ctx.createGain();
      this.wind.gain.value = 0;
      this.tone = ctx.createBiquadFilter();
      this.tone.type = 'lowpass';
      this.pan = ctx.createStereoPanner?.();
      this.wind.connect(this.tone).connect(this.pan || this.master);
      this.pan?.connect(this.master);

      this.ready = {};
      for (const [name, file] of this.files) {
        this.ready[name] = file.then(bytes => bytes && ctx.decodeAudioData(bytes)).then(buffer => {
          if (!buffer) return;
          this.bank[name] = buffer;
          if (name === 'wind') {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(this.wind);
            source.start();
          }
        }).catch(err => console.warn('Cannot decode:', name, err));
      }
      this.files = null;
      ctx.addEventListener('statechange', () => {
        if (ctx.state !== 'running') this.reset(true);
      });
      const pause = () => {
        this.paused = true;
        this.reset(true);
        ctx.suspend().catch(() => {});
      };
      addEventListener('blur', pause);
      addEventListener('focus', () => this.start());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) pause();
        else if (document.hasFocus()) this.start();
      });
      // Some mobile browsers only grant activation at the end of a gesture.
      addEventListener('touchend', () => this.start(), { passive: true });
    }
    if (this.paused || this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    this.paused = false;
  }

  get audible() {
    return !this.muted && !this.paused && this.ctx?.state === 'running';
  }

  setPaused(value) {
    this.gamePaused = value;
    if (!this.ctx) return;
    if (value) {
      this.paused = true;
      this.reset(true);
      this.ctx.suspend().catch(() => {});
    } else this.start();
  }

  reset(immediate = false) {
    this.generation++;
    for (const key of this.active.keys()) this.stop(key, immediate);
    this.nextBreath = (this.ctx?.currentTime || 0) + 0.55;
  }

  stop(key, immediate = false) {
    const voice = this.active.get(key);
    if (!voice) return;
    const t = this.ctx.currentTime;
    // The audio clock freezes on suspension, so a delayed stop would leak
    // part of the old hit on resume.
    if (immediate) voice.source.disconnect();
    else voice.level.gain.setTargetAtTime(0, t, 0.006);
    voice.source.stop(immediate ? t : t + 0.03);
    this.active.delete(key);
  }

  play(key, bank, offset, duration, gain, rate, pan = 0) {
    if (!this.audible) return;
    const buffer = this.bank[bank];
    if (!buffer) {
      // A first contact can coincide with decode. Never replay stale hits on
      // a slow connection, after restart, or after returning to the tab.
      const at = performance.now(), generation = this.generation;
      this.ready[bank].then(() => {
        if (this.bank[bank] && this.generation === generation && performance.now() - at < 90) {
          this.play(key, bank, offset, duration, gain, rate, pan);
        }
      });
      return;
    }
    this.stop(key);
    const ctx = this.ctx, source = ctx.createBufferSource(), level = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    level.gain.value = gain;
    source.connect(level);
    const stereo = pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (stereo) stereo.pan.value = pan;
    level.connect(stereo || this.master);
    stereo?.connect(this.master);
    this.active.set(key, { source, level });
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      stereo?.disconnect();
      if (this.active.get(key)?.source === source) this.active.delete(key);
    };
    source.start(0, offset, duration);
  }

  step(foot, track, ice = 0) {
    const index = track > 0.46 ? this.packed() : this.powder();
    this.play('boot', 'steps', index * CONTACT, CONTACT, 0.5 + 0.055 * Math.random(),
      0.94 + 0.09 * Math.random() + 0.16 * ice, foot ? 0.14 : -0.14);
  }

  slide(dir) {
    this.play('slide', 'ice', 2, 2, 0.54, 1, dir * 0.22);
  }

  axe(hard = 1) {
    this.stop('slide');
    this.play('axe', 'ice', this.strike() * CONTACT, CONTACT, 0.64 * hard,
      0.87 + Math.random() * 0.08, 0.22);
  }

  update({ gust, windSide, exertion, slip, altitude, falling }) {
    if (!this.audible) return;
    const t = this.ctx.currentTime, pressure = Math.min(1, gust / 1.7);
    // The arrow shows travel; the wind is louder on the upwind ear. Keep
    // the sudden change of timbre during a fall off the contact channel.
    this.wind.gain.setTargetAtTime(0.16 + pressure * 0.29 + (falling ? 0.14 : 0), t, 0.13);
    this.tone.frequency.setTargetAtTime((1700 + 4700 * pressure) * (1 - 0.68 * slip), t, 0.12);
    this.pan?.pan.setTargetAtTime(-windSide * pressure * 0.38, t, 0.14);

    if (this.bank.breath && !slip && t >= this.nextBreath) {
      // One sample contains both phases. Keep a quiet interval even at the summit.
      const effort = 0.8 * exertion + 0.2 * altitude;
      const rate = 0.94 + 0.26 * effort;
      this.play('breath', 'breath', this.breath() * BREATH, BREATH, 0.068 + effort * 0.14, rate);
      this.nextBreath = t + BREATH / rate + 1.22 - 1.05 * effort;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    try { localStorage.setItem('arete-muted', this.muted ? '1' : '0'); } catch { /* Session only */ }
    if (this.master) {
      this.reset();
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.012);
    }
    return this.muted;
  }
}
