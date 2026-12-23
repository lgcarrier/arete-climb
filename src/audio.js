// 100% synthesized Web Audio: wind bed + gust whistle, crampon crunch, axe thunk, breathing.
export class AlpineAudio {
  constructor() { this.ctx = null; this.muted = localStorage.getItem('arete-muted') === '1'; this.nextBreath = 0; }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.9;
    this.lpf = ctx.createBiquadFilter(); this.lpf.type = 'lowpass'; this.lpf.frequency.value = 18000; this.lpf.Q.value = 0.4;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(this.lpf).connect(comp).connect(ctx.destination);
    // short open-air reverb (snow absorbs, little rock slap)
    this.verb = ctx.createConvolver(); this.verb.buffer = this._impulse(0.7, 3.5);
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0.18; this.verbSend.connect(this.verb).connect(this.master);
    // wind bed
    const noise = this._noiseBuffer(4, true);
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    this.windLow = ctx.createBiquadFilter(); this.windLow.type = 'lowpass'; this.windLow.frequency.value = 420;
    this.windBand = ctx.createBiquadFilter(); this.windBand.type = 'bandpass'; this.windBand.frequency.value = 700; this.windBand.Q.value = 0.9;
    this.whistle = ctx.createBiquadFilter(); this.whistle.type = 'bandpass'; this.whistle.frequency.value = 1200; this.whistle.Q.value = 9;
    this.gLow = ctx.createGain(); this.gBand = ctx.createGain(); this.gWh = ctx.createGain();
    this.gLow.gain.value = 0.25; this.gBand.gain.value = 0.05; this.gWh.gain.value = 0.0;
    src.connect(this.windLow).connect(this.gLow).connect(this.master);
    src.connect(this.windBand).connect(this.gBand).connect(this.master);
    src.connect(this.whistle).connect(this.gWh).connect(this.master);
    src.start();
    // pre-rendered one-shots
    this.crunch = [0, 1, 2, 3, 4, 5].map((i) => this._crunch(i));
    this.thunk = this._thunk();
    this.spray = this._sprayBuf();
    this.inhale = this._breath(0.9, 900); this.exhale = this._breath(1.1, 650);
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; document.hidden ? this.ctx.suspend() : this.ctx.resume(); });
  }
  _noiseBuffer(sec, stereo) {
    const ctx = this.ctx, b = ctx.createBuffer(stereo ? 2 : 1, ctx.sampleRate * sec, ctx.sampleRate);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); let p = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; p = p * 0.6 + w * 0.4; d[i] = p; } }
    return b;
  }
  _impulse(sec, decay) {
    const ctx = this.ctx, n = ctx.sampleRate * sec, b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  _crunch(seed) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * 0.32), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let r = seed * 9301 + 49297; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    // packed-snow compression: band-limited noise with a squeaky envelope
    let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, env = Math.min(1, t / 0.012) * Math.exp(-t * 13);
      const w = rnd() * 2 - 1; lp += (w - lp) * 0.35; lp2 += (lp - lp2) * 0.5;
      d[i] = (lp - lp2 * 0.6) * env * 0.9;
    }
    // icy crust crackles + crampon point ticks
    const clicks = 22 + Math.floor(rnd() * 14);
    for (let k = 0; k < clicks; k++) {
      const at = Math.floor((0.002 + Math.pow(rnd(), 1.6) * 0.17) * sr), len = Math.floor(sr * (0.001 + rnd() * 0.004)), amp = 0.25 + rnd() * 0.6, f = 2500 + rnd() * 5000;
      for (let i = 0; i < len && at + i < n; i++) d[at + i] += Math.sin(i / sr * f * 6.283) * amp * Math.exp(-i / len * 4) * (rnd() * 0.6 + 0.4);
    }
    // metallic crampon bite
    for (let i = 0; i < sr * 0.05; i++) { const t = i / sr; d[i] += (Math.sin(t * 6200) * 0.12 + Math.sin(t * 9300) * 0.06) * Math.exp(-t * 90); }
    // body thump
    for (let i = 0; i < sr * 0.12; i++) { const t = i / sr; d[i] += Math.sin(t * 2 * Math.PI * 70 * (1 - t * 2)) * 0.5 * Math.exp(-t * 35); }
    return b;
  }
  _thunk() {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * 0.9), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    const parts = [[620, 1, 9], [1711, 0.5, 14], [3350, 0.3, 22], [5230, 0.18, 30], [7400, 0.1, 40]];
    for (let i = 0; i < n; i++) {
      const t = i / sr; let v = 0;
      for (const [f, a, k] of parts) v += Math.sin(t * f * 6.283) * a * Math.exp(-t * k);
      v *= 0.35; v += (Math.random() * 2 - 1) * Math.exp(-t * 60) * 0.7; // impact transient
      v += Math.sin(t * 2 * Math.PI * 95) * Math.exp(-t * 28) * 0.6; // body
      d[i] = v;
    }
    return b;
  }
  _sprayBuf() {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * 0.5), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.6; d[i] = lp * Math.exp(-t * 7) * Math.min(1, t / 0.02) * 0.6; }
    return b;
  }
  _breath(sec, f) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let lp = 0, bp = 0;
    for (let i = 0; i < n; i++) { const t = i / n; lp += ((Math.random() * 2 - 1) - lp) * (f / sr * 6.283); bp = lp - bp * 0.0; d[i] = lp * Math.pow(Math.sin(Math.PI * t), 1.6) * 1.6; }
    return b;
  }
  _play(buf, { gain = 1, rate = 1, verb = 0.2, pan = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (p) { p.pan.value = pan; s.connect(g).connect(p).connect(this.master); } else s.connect(g).connect(this.master);
    if (verb > 0) { const v = this.ctx.createGain(); v.gain.value = verb; g.connect(v).connect(this.verbSend); }
    s.start();
  }
  step(foot, hard = 1) { if (!this.crunch) return; this._play(this.crunch[(Math.random() * 6) | 0], { gain: (0.55 + Math.random() * 0.15) * hard, rate: 0.92 + Math.random() * 0.16, pan: foot ? 0.18 : -0.18 }); }
  axe(hard = 1) { this._play(this.thunk, { gain: 0.7 * hard, rate: 0.95 + Math.random() * 0.1, verb: 0.5, pan: 0.3 }); this._play(this.spray, { gain: 0.5 * hard, rate: 0.9 + Math.random() * 0.2, pan: 0.3 }); }
  update(dt, { wind = 0, gust = 0, exertion = 0, slip = 0, altitude = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.12;
    this.gLow.gain.setTargetAtTime(0.22 + wind * 0.4, t, k);
    this.gBand.gain.setTargetAtTime(0.03 + gust * 0.28, t, k);
    this.windBand.frequency.setTargetAtTime(520 + gust * 900, t, k);
    this.gWh.gain.setTargetAtTime(gust * gust * 0.16, t, 0.2);
    this.whistle.frequency.setTargetAtTime(950 + gust * 900 + Math.sin(t * 1.7) * 120, t, 0.3);
    this.lpf.frequency.setTargetAtTime(slip > 0 ? 700 + (1 - slip) * 3000 : 18000, t, slip > 0 ? 0.05 : 0.4);
    // breathing: faster and louder with exertion and thin air
    const rate = 0.28 + exertion * 0.35 + altitude * 0.12; // breaths per second
    if (t > this.nextBreath && !this.muted) {
      const g = 0.05 + exertion * 0.16;
      this._play(this.inhale, { gain: g * 0.8, rate: 1.0 + exertion * 0.25, verb: 0.05 });
      setTimeout(() => this._play(this.exhale, { gain: g, rate: 0.95 + exertion * 0.2, verb: 0.05 }), (0.45 / Math.max(0.6, rate * 2)) * 1000 + 250);
      this.nextBreath = t + 1 / rate;
    }
  }
  toggleMute() {
    this.muted = !this.muted; localStorage.setItem('arete-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
    return this.muted;
  }
}
