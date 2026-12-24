// Whisper-minimal HUD: altitude, balance arc (only when it matters), wind + axe, toasts, title.
export class Hud {
  constructor() {
    this.el = (id) => document.getElementById(id);
    this.alt = this.el('alt'); this.arc = this.el('bal'); this.tick = this.el('bal-tick'); this.wind = this.el('wind'); this.axe = this.el('axe'); this.toastEl = this.el('toast'); this.timerEl = this.el('timer');
    this.visible = true; this.toastT = 0;
  }
  title(on, auto) {
    const t = this.el('title'); t.classList.toggle('gone', !on);
    if (auto) t.classList.add('again');
  }
  controls(touch) { if (touch) document.body.classList.add('touch-play'); }
  show(on) { this.visible = on; document.body.classList.toggle('nohud', !on); }
  toast(msg, sec = 2.4) { this.toastEl.textContent = msg; this.toastEl.classList.add('on'); clearTimeout(this._tt); this._tt = setTimeout(() => this.toastEl.classList.remove('on'), sec * 1000); }
  fallback(html) { const f = this.el('fallback'); f.innerHTML = '<h1>ARÊTE</h1><p>' + html + '</p>'; f.hidden = false; }
  update(s) {
    if (this._lastAlt !== Math.round(s.alt)) { this._lastAlt = Math.round(s.alt); this.alt.innerHTML = this._lastAlt.toLocaleString('en-US') + ' m <span>/ 4,478 m</span>'; }
    const show = Math.abs(s.b) > 0.14 || s.gust > 0.3 || s.state !== 'walk' && s.state !== 'summit';
    this.arc.style.opacity = show ? Math.min(1, 0.35 + Math.abs(s.b)) : 0;
    const ang = Math.max(-1.15, Math.min(1.15, s.b)) * 52;
    this.tick.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ' 100 100)');
    this.arc.classList.toggle('danger', Math.abs(s.b) > 0.7 || s.state === 'slip');
    const kmh = Math.round(18 + s.gust * 62);
    const w = (s.windDir > 0 ? '→ ' : '← ') + kmh + ' km/h';
    if (this._w !== w) { this._w = w; this.wind.textContent = 'wind ' + w; }
    this.wind.classList.toggle('strong', s.gust > 0.6);
    this.axe.classList.toggle('on', s.plant > 0.5);
    if (s.timer > 0) { const m = Math.floor(s.timer / 60), sec = Math.floor(s.timer % 60); const tx = m + ':' + String(sec).padStart(2, '0'); if (this._tx !== tx) { this._tx = tx; this.timerEl.textContent = tx; } }
    else if (this._tx) { this._tx = this.timerEl.textContent = ''; }
    document.body.classList.toggle('auto', s.auto);
  }
}
