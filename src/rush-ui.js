import { START, SPLIT, FINISH, FORKS, ICE } from './course.js';
import { catchWindow, MEDALS, readBest, WARNING, CATCH, IMPACT } from './rush.js';

const el = id => document.getElementById(id);
const set = (id, value) => {
  const node = el(id);
  if (node.textContent !== value) node.textContent = value;
};
const pad = n => String(n).padStart(2, '0');
function clock(t) {
  const cs = Math.round(t * 100);
  return pad(Math.floor(cs / 6000)) + ':' + pad(Math.floor(cs / 100) % 60) + '.' + pad(cs % 100);
}
function delta(t) {
  return (t < 0 ? '−' : '+') + Math.abs(t).toFixed(2) + ' s';
}
const gauge = until => (WARNING - until) / (WARNING + IMPACT) * 100 + '%';
const targetTime = seconds => clock(seconds).slice(1, 5);
const targets = MEDALS.map(([name, limit]) => name[0].toUpperCase() + name.slice(1) + ' ' +
  (Number.isFinite(limit) ? targetTime(limit) : 'for finishing')).join('  ·  ');

export class RaceUI {
  constructor(command, touch, muted) {
    this.touch = touch;
    this.panel = null;
    this.step = document.querySelector('[data-pad=fwd]');
    for (const button of document.querySelectorAll('[data-action]')) {
      button.addEventListener('click', () => {
        button.blur();
        command(button.dataset.action);
      });
    }
    el('panel').addEventListener('cancel', e => { e.preventDefault(); command('resume'); });
    const target = el('timing').querySelector('i');
    target.style.left = gauge(IMPACT + CATCH);
    target.style.right = 'auto';
    target.style.width = 2 * CATCH / (WARNING + IMPACT) * 100 + '%';
    this.mode('auto');
    this.sound(muted);
  }

  sound(muted) {
    for (const button of document.querySelectorAll('[data-action=mute]')) {
      button.setAttribute('aria-label', muted ? 'Enable sound' : 'Mute sound');
      button.title = button.getAttribute('aria-label') + ' (M)';
      button.querySelector('use').setAttribute('href', muted ? '#quiet' : '#sound');
    }
  }

  mode(mode) {
    const rush = mode === 'rush';
    document.body.classList.toggle('auto', mode === 'auto');
    document.body.classList.toggle('racing', rush);
    document.body.classList.remove('finished');
    el('title').inert = mode !== 'auto';
    el('play-tools').hidden = mode === 'auto';
    el('retry').hidden = !rush;
    el('race').hidden = !rush;
    el('result').hidden = true;
    this.step.textContent = rush ? 'PUSH' : 'STEP';
    this.step.setAttribute('aria-label', rush ? 'Push' : 'Step');
    if (mode === 'auto') {
      const best = readBest();
      el('menu-best').hidden = !best;
      if (best) set('menu-best', 'Personal best   ' + clock(best.time));
    }
  }

  open(panel, g) {
    this.panel = panel;
    const menu = g.mode === 'auto', f = g.mode === 'play';
    const pace = this.touch ? 'PUSH' : 'W / ↑';
    const axe = this.touch ? 'AXE' : 'Space / E';
    set('panel-mode', f ? 'Free Climb' : 'Ridge Rush   /   First Light');
    set('panel-heading', menu ? 'Controls' : 'Paused');
    const rows = [
      [f ? (this.touch ? 'STEP' : 'W / ↑') : pace, f ? 'Hold to step forward.' : 'Hold to accelerate. Release for grip.'],
      [this.touch ? '◀  ▶' : 'A / D', f ? 'Lean against the wind.' : 'Steer toward red for speed or teal for shelter.'],
      [axe, f ? 'Plant the axe. Hold to stay anchored.' : 'Tap in the orange zone for a boost. Hold to brace.'],
      ['Sliding?', 'Use the axe to catch yourself.'],
      [this.touch ? 'Drag' : f ? 'Mouse' : 'Right drag', 'Look around.'],
    ];
    if (!this.touch) rows.push(['R / H / M', (f ? 'Restart at belay' : 'Retry') + ' · Hide HUD · Mute']);
    if (menu) rows.push(['Free Climb', 'Hold ' + (this.touch ? 'STEP' : 'W') + ' to climb the full ridge at your pace.']);
    el('guide').replaceChildren(...rows.map(([key, text]) => {
      const row = document.createElement('div'), b = document.createElement('b');
      b.textContent = key;
      row.append(b, text);
      return row;
    }));
    if (!f) {
      const goals = document.createElement('p');
      goals.textContent = targets;
      el('guide').append(goals);
    }
    set('resume', menu ? 'Back' : 'Resume');
    el('leave').hidden = menu;
    el('panel').showModal();
  }

  close() {
    this.panel = null;
    el('panel').close();
  }

  update(g) {
    if (g.state === 'finish') return;
    const r = g.rush, now = g.timer;
    const progress = (g.s - START) / (FINISH - START);
    set('time', clock(now));
    set('metres', Math.ceil(FINISH - g.s) + ' m');
    el('covered').style.transform = 'scaleX(' + progress + ')';
    el('momentum').style.transform = 'scaleX(' + r.momentum + ')';
    set('surface', r.surface === 'packed' ? 'Packed snow' : r.surface === 'ice' ? 'Blue ice' : 'Powder');
    set('speed', r.speed.toFixed(1) + ' m/s');
    const split = r.split && r.best ? r.split - r.best.split : 0;
    set('split', r.split ? 'Split   ' + (r.best ? delta(split) : clock(r.split))
      : r.best ? 'Best   ' + clock(r.best.time) : 'Gold   1:10');
    el('split').classList.toggle('ahead', split < 0);

    const fork = FORKS[r.windIndex];
    const choose = fork && g.s > fork.start - 2 && !r.caught;
    const edge = Math.abs(r.side) > 0.72;
    const guide = el('line-guide');
    guide.classList.toggle('active', g.state === 'walk' &&
      (choose || r.surface === 'ice' || Math.abs(r.side) > 0.14 || Math.abs(g.latV) > 0.1));
    guide.classList.toggle('danger', edge || Math.abs(g.b) > 0.74);
    el('position').setAttribute('transform', 'rotate(' + r.side * 65 + ' 90 91)');
    const lee = el('lee');
    lee.style.display = choose ? '' : 'none';
    if (choose) {
      lee.setAttribute('transform', fork.shelter > 0 ? '' : 'translate(180) scale(-1 1)');
      lee.setAttribute('stroke-dasharray', '0 ' + r.shelterStart + ' ' + (0.72 - r.shelterStart) + ' 1');
    }

    const axe = this.touch ? 'AXE' : 'Space';
    const push = this.touch ? 'PUSH' : 'W';
    const steer = this.touch ? '◀ / ▶' : 'A / D';
    const vulnerable = g.state === 'walk' && !r.sheltered && !r.caught;
    const timing = vulnerable && r.untilGust < Infinity && r.untilGust >= -IMPACT && !g.plantTarget;
    el('timing').hidden = !timing;
    if (timing) el('timing').style.setProperty('--cursor', gauge(r.untilGust));
    const wind = g.wind.dir === 1 ? 'Wind →' : '← Wind';
    let title = '', hint = '';
    if (g.state === 'slip') {
      title = 'Slipping'; hint = 'Press ' + axe + ' to catch yourself';
    } else if (g.state === 'fall') {
      title = 'Fell'; hint = 'Returning to last anchor';
    } else if (g.state === 'arrest') {
      title = 'Caught'; hint = 'Pulling back onto the ridge';
    } else if (now < r.noticeUntil && !timing) {
      title = r.notice;
    } else if (g.plantTarget) {
      title = 'Braced'; hint = r.windStart && !r.caught ? 'Hold through the gust' : 'Release to move';
    } else if (timing) {
      title = catchWindow(r) ? 'Tap ' + axe + ' now' : wind;
      hint = 'Tap ' + axe + ' on orange or hold to brace';
    } else if (edge) {
      title = g.lat > 0 ? '← Lean left' : 'Lean right →';
    } else if (r.sheltered) {
      title = 'Sheltered'; hint = 'Stay in the teal zone';
    } else if (r.untilGust < 0 && !r.caught) {
      title = wind; hint = 'Hold ' + axe + ' to brace';
    } else if (now < 4) {
      title = 'Hold ' + push + ' to accelerate'; hint = 'Tap ' + steer + ' to steer';
    } else if (g.s > ICE.start - 3 && g.s < ICE.end - 2) {
      title = 'Ice crossing'; hint = 'Ease off or steer left';
    } else if (r.split && now - r.split < 2.5) {
      title = 'Halfway'; hint = r.best ? delta(split) + ' vs best' : clock(r.split);
    } else if (g.s > FORKS.at(-1).end) {
      title = 'Push to the finish';
    } else if (choose && g.s < fork.warning) {
      title = fork.shelter === 1 ? '← Fast    /    Shelter →' : '← Shelter    /    Fast →';
      hint = 'Tap ' + steer + ' to shift your line';
    }
    set('cue', title);
    set('advice', hint);
    el('coach').hidden = !title;
    el('coach').classList.toggle('urgent', g.state === 'slip' || (timing && catchWindow(r)));
  }

  finish(g) {
    const r = g.rush;
    el('race').hidden = el('play-tools').hidden = true;
    document.body.classList.add('finished');
    el('result').hidden = false;
    el('result').dataset.medal = r.medal;
    set('medal', r.medal);
    set('final-time', clock(g.timer));
    set('record', r.record ? 'Personal best' : delta(g.timer - r.best.time) + ' vs best');
    el('clean').hidden = !!r.slips;
    const stat = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
    set('summary', (r.slips ? stat(r.saves, 'save') + '  ·  ' + stat(r.falls, 'fall') + '  ·  ' : '')
      + stat(r.perfects, 'perfect plant'));
    const prev = r.previous;
    const legs = [r.split, g.timer - r.split];
    const diffs = prev && [legs[0] - prev.split, legs[1] - (prev.time - prev.split)];
    el('comparison').replaceChildren(...['First ' + (SPLIT - START), 'Final ' + (FINISH - SPLIT)].map((name,i) => {
      const row = document.createElement('div');
      row.textContent = name + ' m    ' + clock(legs[i]);
      if (diffs) {
        const diff = document.createElement('span');
        diff.className = diffs[i] < 0 ? 'gain' : diffs[i] > Math.max(0, diffs[1-i]) ? 'loss' : '';
        diff.textContent = delta(diffs[i]);
        row.append(diff);
      }
      return row;
    }));
    const next = MEDALS[MEDALS.findIndex(([name]) => name === r.medal) - 1];
    set('targets', next ? 'Next medal   ·   ' + next[0] + '   ' + clock(next[1]) : 'All medal targets beaten');
  }
}
