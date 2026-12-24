// Keyboard (QWERTY + AZERTY), pointer lock + drag-look, touch pads, Web Gamepad API.
export class Input {
  constructor(canvas, touch) {
    this.canvas = canvas; this.down = new Set(); this.handlers = {}; this.mx = 0; this.my = 0; this.plantEdge = false; this.mouseHeld = false;
    this.t = { fwd: false, left: false, right: false, axe: false }; this.touch = touch; this.sens = 0.0023;
    const keyOf = (e) => (e.key || '').toLowerCase();
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
      if (e.target.tagName === 'BUTTON' && ['Enter', ' '].includes(e.key)) return;
      if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); return; }
      const k = keyOf(e), c = e.code;
      this.down.add(c); this.down.add('k:' + k);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c)) e.preventDefault();
      this.emit('action');
      if (this.isMove()) this.emit('takeover');
      if (c === 'Space' || c === 'KeyE' || k === 'e') { this.plantEdge = true; this.emit('takeover'); }
      if (['h', 'p', 'r', 'm', 'enter', 'escape'].includes(k)) this.emit('key', k);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); this.down.delete('k:' + keyOf(e)); });
    addEventListener('blur', () => this.clear());
    // mouse: pointer lock on first click, drag-look fallback, click = plant axe
    let drag = null;
    canvas.addEventListener('contextmenu', (e) => { if (this.racing) e.preventDefault(); });
    canvas.addEventListener('mousedown', (e) => {
      if (this.racing) {
        if (e.button === 2) drag = { x:e.clientX, y:e.clientY, moved:0, first:true };
        if (e.button === 0) { this.emit('action'); this.plantEdge = true; this.mouseHeld = true; }
        return;
      }
      if (e.button !== 0) return;
      this.emit('action');
      const locked = document.pointerLockElement === canvas;
      if (!locked) {
        drag = { x: e.clientX, y: e.clientY, moved: 0, first: !this.took };
        try { const p = canvas.requestPointerLock && canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
      } else { this.plantEdge = true; this.mouseHeld = true; }
      this.took = true; this.emit('takeover');
    });
    addEventListener('mouseup', () => {
      if (drag && drag.moved < 6 && !drag.first && document.pointerLockElement !== canvas) this.plantEdge = true;
      drag = null; this.mouseHeld = false;
    });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) { this.mx += e.movementX; this.my += e.movementY; }
      else if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); this.mx += dx * 1.4; this.my += dy * 1.4; }
    });
    // touch: drag anywhere that is not a pad to look
    const looks = new Map();
    this.clear = (keepPush = false) => {
      for (const key of this.down) {
        if (!keepPush || !['KeyW', 'ArrowUp', 'k:z', 'k:w'].includes(key)) this.down.delete(key);
      }
      this.mouseHeld = this.plantEdge = false;
      this.mx = this.my = 0;
      drag = null;
      looks.clear();
      for (const k in this.t) this.t[k] = false;
      document.querySelectorAll('[data-pad].on').forEach(el => el.classList.remove('on'));
    };
    canvas.addEventListener('touchstart', (e) => {
      this.emit('action'); this.emit('takeover');
      for (const t of e.changedTouches) looks.set(t.identifier, { x: t.clientX, y: t.clientY });
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) { const l = looks.get(t.identifier); if (!l) continue; this.mx += (t.clientX - l.x) * 1.8; this.my += (t.clientY - l.y) * 1.8; l.x = t.clientX; l.y = t.clientY; }
      e.preventDefault();
    }, { passive: false });
    const endT = (e) => { for (const t of e.changedTouches) looks.delete(t.identifier); };
    canvas.addEventListener('touchend', endT); canvas.addEventListener('touchcancel', endT);
    document.querySelectorAll('[data-pad]').forEach((el) => {
      const k = el.dataset.pad;
      const on = (e) => { e.preventDefault(); this.emit('action'); this.emit('takeover'); this.t[k] = true; el.classList.add('on'); if (k === 'axe') this.plantEdge = true; };
      const off = (e) => { e.preventDefault(); this.t[k] = false; el.classList.remove('on'); };
      el.addEventListener('touchstart', on, { passive: false }); el.addEventListener('touchend', off, { passive: false }); el.addEventListener('touchcancel', off, { passive: false });
      el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); el.addEventListener('mouseleave', off);
    });
    this.gpPrev = [];
    this.menuButtons = [];
  }
  // Keep the menu buttons responsive even while the simulation is paused.
  pollMenu() {
    for (const pad of navigator.getGamepads?.() || []) {
      if (!pad || pad.mapping !== 'standard') continue;
      const previous = this.menuButtons[pad.index] || 0;
      const buttons = (pad.buttons[9]?.pressed ? 1 : 0) |
        (pad.buttons[8]?.pressed ? 2 : 0) | (pad.buttons[3]?.pressed ? 4 : 0);
      this.menuButtons[pad.index] = buttons;
      const down = buttons & ~previous;
      if (down & 1) this.emit('key', 'start');
      else if (down & 2) this.emit('key', 'back');
      else if ((down & 4) && this.racing) this.emit('key', 'r');
    }
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, a) { (this.handlers[ev] || []).forEach((f) => f(a)); }
  has(...ks) { return ks.some((k) => this.down.has(k)); }
  isMove() { return this.has('KeyW', 'ArrowUp', 'k:z', 'k:w', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'k:q', 'k:a', 'k:d'); }
  rumble(m, ms) { try { for (const gp of navigator.getGamepads ? navigator.getGamepads() : []) gp && gp.vibrationActuator && gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: m, weakMagnitude: m }); } catch (e) {} }
  state() {
    let fwd = this.has('KeyW', 'ArrowUp', 'k:z', 'k:w') || this.t.fwd;
    let steer = (this.has('KeyD', 'ArrowRight', 'k:d') || this.t.right ? 1 : 0) - (this.has('KeyA', 'ArrowLeft', 'k:q', 'k:a') || this.t.left ? 1 : 0);
    let lx = -this.mx * this.sens, ly = -this.my * this.sens; this.mx = this.my = 0;
    let plant = this.plantEdge; this.plantEdge = false;
    let held = this.has('Space', 'KeyE', 'k:e') || this.mouseHeld || this.t.axe;
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gps) {
      if (!gp) continue;
      const dz = (v) => (Math.abs(v) < 0.16 ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - 0.16) / 0.84, 1.6));
      const ax = gp.axes;
      if (dz(ax[1]) < -0.3 || (gp.buttons[6] && gp.buttons[6].value > 0.3)) {
        fwd = true;
        this.emit('takeover');
      }
      steer += dz(ax[0]);
      lx -= dz(ax[2] || 0) * 0.035; ly -= dz(ax[3] || 0) * 0.025;
      const pb = !!((gp.buttons[0] && gp.buttons[0].pressed) || (gp.buttons[7] && gp.buttons[7].value > 0.5));
      if (pb && !this.gpPrev[gp.index]) { plant = true; this.emit('takeover'); }
      if (pb) held = true;
      if (Math.abs(ax[0]) > 0.3 || Math.abs(ax[1]) > 0.3) this.emit('takeover');
      this.gpPrev[gp.index] = pb;
    }
    return { fwd, steer: Math.max(-1, Math.min(1, steer)), lookX: lx, lookY: ly, plant, plantHeld: held };
  }
}
