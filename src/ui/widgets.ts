import { radiusOf } from '../render/scene';
import { button, h, icon, noFling, svg } from './dom';

export function slider(label: string, value: number, o: { min: number; max: number; step: number; text: (v: number) => string; input: (v: number) => void; done?: () => void }): HTMLElement {
  const out = h('output', o.text(value));
  const paint = (el: HTMLInputElement): void => el.style.setProperty('--v', `${((Number(el.value) - o.min) / (o.max - o.min)) * 100}%`);
  const el = h('input', {
    type: 'range', min: String(o.min), max: String(o.max), step: String(o.step), 'aria-label': label,
    oninput: () => {
      paint(el);
      out.textContent = o.text(Number(el.value));
      o.input(Number(el.value));
    },
    onchange: () => o.done?.(),
  });
  el.value = String(value);
  paint(el);
  return h('label.slide', h('span', label), out, el);
}

export function toggle(label: string, on: boolean, change: (v: boolean) => void): HTMLElement {
  const b = h('button.switch', {
    type: 'button', role: 'switch', 'aria-checked': String(on),
    onclick: () => {
      on = !on;
      b.setAttribute('aria-checked', String(on));
      change(on);
    },
  }, h('span', label), h('i'));
  return b;
}

/** Nine sizes on one tube that really gets wider. Drag anywhere on it. */
export function sizer(size: number, input: (n: number) => void, done: () => void): { el: HTMLElement; set: (n: number) => void } {
  const W = 360;
  const x = (n: number): number => 24 + ((n - 1) / 8) * (W - 48);
  const top: string[] = [];
  const bottom: string[] = [];
  for (let n = 1; n <= 9; n += 0.25) {
    const r = radiusOf(n) * 7.2;
    top.push(`${x(n).toFixed(1)} ${(36 - r).toFixed(1)}`);
    bottom.unshift(`${x(n).toFixed(1)} ${(36 + r).toFixed(1)}`);
  }
  const ticks = Array.from({ length: 9 }, (_, i) => `<text x="${x(i + 1)}" y="40.5" text-anchor="middle" font-size="13" font-weight="700" fill="#070a12" fill-opacity="${i < 2 ? 0 : 0.55}">${i + 1}</text>`).join('');
  const knob = h('div.knob');
  const el = h('div.sizer', { role: 'slider', tabindex: 0, 'aria-label': 'Vessel size', 'aria-valuemin': 1, 'aria-valuemax': 9 },
    svg(`<svg viewBox="0 0 ${W} 72" preserveAspectRatio="none"><path d="M${top.join('L')}L${bottom.join('L')}Z" fill="#c9bfae"/>${ticks}</svg>`, ''), knob);
  const set = (n: number): void => {
    size = n;
    knob.textContent = String(n);
    knob.style.left = `${(x(n) / W) * 100}%`;
    // the numeral itself widens with the vessel
    knob.style.fontStretch = `${50 + n * 11}%`;
    el.setAttribute('aria-valuenow', String(n));
  };
  const at = (e: PointerEvent): void => {
    const r = el.getBoundingClientRect();
    const n = Math.min(9, Math.max(1, Math.round(((((e.clientX - r.left) / r.width) * W - 24) / (W - 48)) * 8 + 1)));
    if (n !== size) {
      set(n);
      input(n);
    }
  };
  noFling(el);
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    at(e);
  });
  el.addEventListener('pointermove', (e) => e.buttons && at(e));
  el.addEventListener('pointerup', done);
  el.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const n = Math.min(9, Math.max(1, size + d));
    if (d && n !== size) {
      set(n);
      input(n);
      done();
    }
  });
  set(size);
  return { el, set };
}

export function select<T extends string>(label: string, value: T, options: [T, string][], change: (v: T) => void): HTMLSelectElement {
  const el = h('select', { 'aria-label': label, onchange: () => change(el.value as T) }, ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  el.value = value;
  return el;
}

export const head = (title: string, close: () => void, sub?: string): HTMLElement =>
  h('div.head', h('div', h('h2', title), sub ? h('p.mute.small', sub) : null), button(null, close, { icon: 'close', cls: 'round soft', title: 'Close' }));

export const pip = (m: number): HTMLElement => h('i.pip', { class: `m${m}` });
export { icon };
