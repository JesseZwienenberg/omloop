import type { Attempt } from '../game/save';
import { AIM_NAME, type Aim, type Targets } from '../game/medals';
import type { Snap } from '../sim/types';
import type { RunLog } from '../sim/run';
import { clock, noFling } from './dom';

export const show = (aim: Aim, v: number): string => (aim === 'time' ? clock(v) : aim === 'energy' ? `${v.toFixed(2)} kJ` : `${Math.round(v)} mL`);

/** Attempts in two scores at once. Down and left is better; the line joins the best trade-offs. */
export function pareto(list: Attempt[], x: Aim, y: Aim, latest: Attempt | null, t: Targets | null, picked: Attempt | null): { svg: string; at: { a: Attempt; x: number; y: number }[] } {
  const W = 360;
  const H = 190;
  const pad = { l: 14, r: 16, t: 18, b: 26 };
  const xs = list.map((a) => a[x]);
  const ys = list.map((a) => a[y]);
  if (t) {
    xs.push(t[x][3]!, t[x][1]!);
    ys.push(t[y][3]!, t[y][1]!);
  }
  const span = (v: number[]): [number, number] => {
    const a = Math.min(...v);
    const b = Math.max(...v);
    const m = (b - a || a * 0.1 || 1) * 0.08;
    return [a - m, b + m];
  };
  const [x0, x1] = span(xs);
  const [y0, y1] = span(ys);
  const X = (v: number): number => pad.l + ((v - x0) / (x1 - x0)) * (W - pad.l - pad.r);
  const Y = (v: number): number => H - pad.b - ((v - y0) / (y1 - y0)) * (H - pad.t - pad.b);
  const front = list.filter((a) => !list.some((b) => b !== a && b[x] <= a[x] && b[y] <= a[y] && (b[x] < a[x] || b[y] < a[y]))).sort((a, b) => a[x] - b[x]);
  let s = '';
  if (t) {
    const gx = X(t[x][2]!);
    const gy = Y(t[y][2]!);
    s += `<path d="M${gx} ${pad.t}V${H - pad.b}M${pad.l} ${gy}H${W - pad.r}" stroke="#ffd66b" stroke-opacity=".45" stroke-dasharray="3 5"/><text x="${gx + 4}" y="${pad.t + 4}" fill="#ffd66b" font-size="12">gold</text>`;
  }
  s += `<path d="M${front.map((a) => `${X(a[x]).toFixed(1)} ${Y(a[y]).toFixed(1)}`).join('L')}" fill="none" stroke="#efe6d8" stroke-opacity=".35" stroke-width="2"/>`;
  const at = list.map((a) => ({ a, x: X(a[x]) / W, y: Y(a[y]) / H }));
  for (const p of at) {
    const now = p.a === latest;
    const f = front.includes(p.a);
    s += `<circle cx="${p.x * W}" cy="${p.y * H}" r="${now ? 7 : 5}" fill="${now ? '#ff6f52' : f ? '#efe6d8' : '#4a5775'}"${p.a === picked ? ' stroke="#efe6d8" stroke-width="3" stroke-opacity=".6"' : ''}/>`;
  }
  s += `<text x="${W - pad.r}" y="${H - 8}" text-anchor="end" fill="#98a3bb" font-size="12.5">← less ${AIM_NAME[x].toLowerCase()}</text><text x="${pad.l}" y="13" fill="#98a3bb" font-size="12.5">↓ ${y === 'vol' ? 'smaller vessels' : `less ${AIM_NAME[y].toLowerCase()}`}</text>`;
  return { svg: `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" font-family="Mona, sans-serif" font-weight="600">${s}</svg>`, at };
}

interface Row {
  name: string;
  get: (s: Snap) => number;
  text: (v: number) => string;
  min: number;
  max: number;
  bad: (v: number) => boolean;
  mark?: number;
}
/** Four small graphs that share one time axis, with a cursor that scrubs. */
export class Timeline {
  readonly el = document.createElement('canvas');
  at = 0;
  constructor(private readonly frames: Snap[], private readonly log: RunLog[], private readonly vital: number, readonly trouble: number, private readonly onScrub: (i: number) => void) {
    this.el.className = 'graph';
    this.el.tabIndex = 0;
    this.el.setAttribute('role', 'slider');
    this.el.setAttribute('aria-label', 'Scrub through the run');
    const go = (e: PointerEvent): void => {
      const r = this.el.getBoundingClientRect();
      this.set(Math.round(((e.clientX - r.left - 8) / (r.width - 16)) * (this.frames.length - 1)));
    };
    noFling(this.el);
    this.el.addEventListener('pointerdown', (e) => {
      this.el.setPointerCapture(e.pointerId);
      go(e);
    });
    this.el.addEventListener('pointermove', (e) => e.buttons && go(e));
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') this.set(this.at - 3);
      if (e.key === 'ArrowRight') this.set(this.at + 3);
    });
  }
  set(i: number): void {
    this.at = Math.min(this.frames.length - 1, Math.max(0, i));
    this.draw();
    this.onScrub(this.at);
  }
  draw(): void {
    const { el, frames } = this;
    const W = el.clientWidth || 380;
    const H = el.clientHeight || 128;
    const d = Math.min(3, devicePixelRatio || 1);
    if (el.width !== Math.round(W * d)) {
      el.width = Math.round(W * d);
      el.height = Math.round(H * d);
    }
    const c = el.getContext('2d')!;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, W, H);
    const o = this.vital;
    const rows: Row[] = [
      { name: 'Pressure', get: (s) => s.pa, text: (v) => v.toFixed(0), min: 20, max: 180, bad: (v) => v < 65, mark: 55 },
      { name: 'Oxygen', get: (s) => (s.organs[o]?.sat ?? 1) * 100, text: (v) => `${v.toFixed(0)}%`, min: 0, max: 105, bad: (v) => v < 60 },
      { name: 'Lactate', get: (s) => s.lac, text: (v) => v.toFixed(1), min: 0, max: Math.max(12, ...frames.map((f) => f.lac)), bad: (v) => v > 12 },
      { name: 'Core', get: (s) => s.core, text: (v) => `${v.toFixed(1)}°`, min: 35, max: 40.6, bad: (v) => v > 39.4 || v < 35.8, mark: 40.5 },
    ];
    const h = H / rows.length;
    const X = (i: number): number => 8 + (i / Math.max(1, frames.length - 1)) * (W - 16);
    const total = frames[frames.length - 1]!.t || 1;
    c.fillStyle = '#ffffff0a';
    let even = false;
    const marks = this.log.filter((l) => l.kind === 'phase').map((l) => l.t).concat(total);
    for (let i = 0; i + 1 < marks.length; i++) {
      if (even) c.fillRect(8 + (marks[i]! / total) * (W - 16), 0, ((marks[i + 1]! - marks[i]!) / total) * (W - 16), H);
      even = !even;
    }
    rows.forEach((r, k) => {
      const Y = (v: number): number => (k + 1) * h - 4 - Math.min(1, Math.max(0, (v - r.min) / (r.max - r.min))) * (h - 8);
      if (r.mark !== undefined) {
        c.strokeStyle = '#ff546866';
        c.setLineDash([3, 4]);
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(8, Y(r.mark));
        c.lineTo(W - 8, Y(r.mark));
        c.stroke();
        c.setLineDash([]);
      }
      c.lineWidth = 2;
      c.lineJoin = 'round';
      let was: boolean | null = null;
      frames.forEach((f, i) => {
        const v = r.get(f);
        const bad = r.bad(v);
        if (bad !== was) {
          if (was !== null) {
            c.lineTo(X(i), Y(v));
            c.stroke();
          }
          c.beginPath();
          c.moveTo(X(i), Y(v));
          c.strokeStyle = bad ? '#ff5468' : '#b9c4d8';
          was = bad;
        } else c.lineTo(X(i), Y(v));
      });
      c.stroke();
      const v = r.get(frames[this.at]!);
      c.font = '600 12px Mona, sans-serif';
      const label = `${r.name} ${r.text(v)}`;
      const w = c.measureText(label).width + 10;
      const left = X(this.at) > W / 2;
      c.fillStyle = '#070a12c8';
      c.fillRect(left ? 6 : W - w - 6, k * h + 5, w, 17);
      c.fillStyle = r.bad(v) ? '#ff7f8e' : '#efe6d8';
      c.fillText(label, left ? 11 : W - w - 1, k * h + 18);
    });
    for (const l of this.log)
      if (l.kind === 'rule-on') {
        c.fillStyle = '#ffd66b';
        c.fillRect(8 + (l.t / total) * (W - 16) - 1, H - 7, 2.5, 7);
      }
    if (this.trouble >= 0) {
      const x = 8 + (this.trouble / total) * (W - 16);
      c.fillStyle = '#ffb547';
      c.beginPath();
      c.moveTo(x - 6, 0);
      c.lineTo(x + 6, 0);
      c.lineTo(x, 9);
      c.fill();
      c.fillRect(x - 0.75, 0, 1.5, H);
    }
    const x = X(this.at);
    c.fillStyle = '#efe6d8';
    c.fillRect(x - 1, 0, 2, H);
    c.beginPath();
    c.arc(x, H / 2, 6, 0, 7);
    c.fill();
  }
}
