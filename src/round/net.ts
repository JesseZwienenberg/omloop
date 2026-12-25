import { dist, nearest, pathLength, type Pt } from '../sim/geom';
import type { Site } from './bodies';
import type { Round } from './sim';
import type { Space } from './space';

/**
 * One network: the whole body, or the inside of one organ. Everything that is fed is a tank that runs empty.
 * Blood cells leave a source, take the quickest way through the vessels, fill the tank a little, and come
 * back. Every stop and junction lets cells through one by one, so sharing a vessel is cheap and slow, and a
 * vessel of its own is dear and quick.
 */
export type Cargo = 'air' | 'sugar';
export interface Node {
  id: string;
  kind: 'source' | 'organ' | 'join';
  p: Pt;
  site?: Site;
  cargo?: Cargo;
  /** Cells that belong to a source, and how many are home. */
  fleet: number;
  home: number;
  /** What an organ holds, in cells, and what is on its way to it. */
  has: Record<Cargo, number>;
  coming: Record<Cargo, number>;
  born: number;
  /** 0..1 while a tank is dry; the organ faints at 1. */
  alarm: number;
  /** Seconds of this day in which the tank was not dry. */
  wet: number;
  /** Cells that wait in line here, smoothed. */
  queue: number;
  free: number;
  emit: number;
  /** Time of the last delivery, for the view. */
  fed: number;
}
export interface Line { id: string; a: string; b: string; pts: Pt[]; len: number;
  /** 0, or the number of the prize that made it wide, which both halves of a split vessel share. */
  wide: number; busy: number; clot: number }
export interface Cell { id: number; src: Node; cargo: Cargo; full: boolean; line: Line; dir: 1 | -1; s: number; wait: number; to: Node }
export const CARGO = ['air', 'sugar'] as const;

/** How many cells fill a tank. */
export const FULL: Record<Cargo, number> = { air: 8, sugar: 5 };
const SPEED = 30;
const GAP = 3.4;
const PASS = 0.36;
/** Seconds that an organ can stay dry. */
export const DRY = 20;

/** How close a vessel comes before it touches, in cm. */
export const touch = (n: Node): number => (n.kind === 'source' ? 6.2 : n.kind === 'organ' ? 4.3 : 2.6);

export class Net {
  nodes = new Map<string, Node>();
  lines = new Map<string, Line>();
  cells: Cell[] = [];
  n = 0;

  /**
   * `host` is the organ whose tank feeds this network, if it has one: the heart and the stomach feed their
   * own inside. `scale` is what one unit of length costs in cm of vessel.
   */
  constructor(readonly g: Round, readonly id: string, readonly space: Space, readonly scale: number, readonly host: Node | null) {}

  node(id: string, kind: Node['kind'], p: Pt): Node {
    const n: Node = { id, kind, p, fleet: 0, home: 0, has: { air: 0, sugar: 0 }, coming: { air: 0, sugar: 0 }, born: this.g.t, alarm: 0, wet: 0, queue: 0, free: 0, emit: 0, fed: -9 };
    this.nodes.set(id, n);
    return n;
  }
  source(id: string, p: Pt, cargo: Cargo, fleet: number): Node {
    const n = this.node(id, 'source', p);
    Object.assign(n, { cargo, fleet, home: fleet });
    return n;
  }
  get organs(): Node[] {
    return [...this.nodes.values()].filter((n) => n.kind === 'organ');
  }
  // ------------------------------------------------------------------ building

  linesOf(id: string): Line[] {
    return [...this.lines.values()].filter((l) => l.a === id || l.b === id);
  }
  /** Draw from a to b. A new end on a vessel must have been made with `join` first. */
  add(a: string, b: string, pts: Pt[]): Line | null {
    const len = pathLength(pts);
    if (a === b || len * this.scale > this.g.stock) return null;
    const l: Line = { id: 'l' + this.n++, a, b, pts, len, wide: 0, busy: 0, clot: 0 };
    this.lines.set(l.id, l);
    this.g.stock -= len * this.scale;
    let parts = [l];
    for (const n of [...this.nodes.values()]) if (n.id !== a && n.id !== b) parts = this.thread(n, parts);
    this.changed();
    return l;
  }
  /**
   * What touches is connected: a vessel that runs over an organ stops there. So nothing ever lies
   * on a vessel without belonging to it.
   */
  private thread(n: Node, among: Line[]): Line[] {
    return among.flatMap((l) => {
      if (l.a === n.id || l.b === n.id) return [l];
      const h = nearest(n.p, l.pts);
      if (h.d > touch(n)) return [l];
      this.join(l, h.at, n);
      return [...this.lines.values()].slice(-2);
    });
  }
  /** Something wakes up: vessels that already run there are connected at once. */
  catch(n: Node): boolean {
    this.thread(n, [...this.lines.values()]);
    if (!this.linesOf(n.id).length) return false;
    this.changed();
    return true;
  }
  /** Put a junction on a vessel, or let it run through a stop that is already there. */
  join(l: Line, at: Pt, stop?: Node): Node {
    this.lastSurvey = -1;
    const hit = nearest(at, l.pts);
    const n = stop ?? this.node('j' + this.n++, 'join', hit.at);
    const keep = stop ? touch(stop) : 0;
    const p1 = [...l.pts.slice(0, hit.i + 1).filter((p, i) => !i || dist(p, n.p) > keep), n.p];
    const p2 = [n.p, ...l.pts.slice(hit.i + 1).filter((p, i, all) => i === all.length - 1 || dist(p, n.p) > keep)];
    const one: Line = { ...l, id: 'l' + this.n++, b: n.id, pts: p1, len: pathLength(p1) };
    const two: Line = { ...l, id: 'l' + this.n++, a: n.id, pts: p2, len: pathLength(p2) };
    this.lines.delete(l.id);
    this.lines.set(one.id, one).set(two.id, two);
    if (l.clot) two.clot = 0;
    this.g.stock = Math.max(0, this.g.stock + (l.len - one.len - two.len) * this.scale);
    for (const c of this.cells) {
      if (c.line !== l) continue;
      const x = c.dir > 0 ? c.s : l.len - c.s;
      c.line = x < one.len ? one : two;
      const y = x < one.len ? x : x - one.len;
      c.s = Math.min(c.line.len, Math.max(0, c.dir > 0 ? y : c.line.len - y));
    }
    return n;
  }
  /** Take a vessel away and get it back. */
  cut(l: Line): void {
    this.lines.delete(l.id);
    this.g.stock += l.len * this.scale;
    if (l.wide && ![...this.lines.values()].some((x) => x.wide === l.wide)) this.g.items.wide++;
    for (const c of this.cells.filter((c) => c.line === l)) this.recall(c);
    for (const id of [l.a, l.b]) this.tidy(id);
    this.changed();
  }
  /** A junction with two lines left is no junction any more. */
  tidy(id: string): void {
    const n = this.nodes.get(id);
    if (!n || n.kind !== 'join') return;
    this.lastSurvey = -1;
    const ls = this.linesOf(id);
    if (ls.length === 0) this.nodes.delete(id);
    if (ls.length !== 2 || !ls[0]!.wide !== !ls[1]!.wide) return;
    const [x, y] = ls as [Line, Line];
    const p = x.b === id ? x.pts : [...x.pts].reverse();
    const q = y.a === id ? y.pts : [...y.pts].reverse();
    const pts = [...p, ...q.slice(1)];
    const m: Line = { ...x, id: 'l' + this.n++, a: x.b === id ? x.a : x.b, b: y.a === id ? y.b : y.a, pts, len: pathLength(pts), clot: 0 };
    if (m.a === m.b) return;
    for (const c of this.cells) {
      if (c.line !== x && c.line !== y) continue;
      const w = c.dir > 0 ? c.s : c.line.len - c.s;
      let at = c.line === x ? (x.b === id ? w : x.len - w) : x.len + (y.a === id ? w : y.len - w);
      const onward = c.line === x ? (c.dir > 0) === (x.b === id) : (c.dir > 0) === (y.a === id);
      at = Math.min(m.len, Math.max(0, at));
      c.dir = onward ? 1 : -1;
      c.s = onward ? at : m.len - at;
      c.line = m;
    }
    if (x.wide !== y.wide && ![...this.lines.values()].some((l) => l !== y && l.wide === y.wide)) this.g.items.wide++;
    this.lines.delete(x.id);
    this.lines.delete(y.id);
    this.lines.set(m.id, m);
    this.nodes.delete(id);
  }
  widen(l: Line): boolean {
    if (l.wide || !this.g.items.wide) return false;
    this.g.items.wide--;
    l.wide = ++this.g.wides;
    this.changed();
    return true;
  }
  changed(): void {
    this.lastSurvey = -1;
    if (this.id === 'body') this.g.remember();
  }

  // ------------------------------------------------------------------ finding the way

  private ways = new Map<string, Map<string, { d: number; line: Line | null }>>();
  /** How long a stop holds a cell. */
  pass(n: Node, wide: boolean | number): number {
    const k = this.linesOf(n.id).length;
    const base = n.kind === 'join' ? (k > 2 ? PASS : 0) : k > 1 ? PASS * 0.85 : 0.1;
    return base * (wide ? 0.6 : 1) * (this.g.racing > 0 ? 0.5 : 1);
  }
  /** Shortest time from everywhere to `to`, with the line to take first. Traffic counts, so it is refreshed. */
  private field(to: Node): Map<string, { d: number; line: Line | null }> {
    // while you plan no time passes, so what you build counts at once
    if (this.lastSurvey < 0) {
      this.lastSurvey = this.g.t;
      this.survey();
    }
    let f = this.ways.get(to.id);
    if (f) return f;
    f = new Map([[to.id, { d: 0, line: null }]]);
    const load = this.load;
    const open = [to.id];
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (f.get(open[i]!)!.d < f.get(open[k]!)!.d) k = i;
      const id = open.splice(k, 1)[0]!;
      const d = f.get(id)!.d;
      const hold = id === to.id ? 0 : this.pass(this.nodes.get(id)!, false) * 1.6;
      for (const l of this.adj.get(id) ?? []) {
        const o = l.a === id ? l.b : l.a;
        const queue = load.get(l.id + (l.b === id ? '>' : '<')) ?? 0;
        const e = d + hold + l.len / (SPEED * (l.wide ? 1.35 : 1)) + queue * (l.wide ? 0.12 : 0.24) + (l.clot ? 40 : 0);
        const was = f.get(o);
        if (was && was.d <= e) continue;
        if (!was) open.push(o);
        f.set(o, { d: e, line: l });
      }
    }
    this.ways.set(to.id, f);
    return f;
  }
  private adj = new Map<string, Line[]>();
  private load = new Map<string, number>();
  private survey(): void {
    this.ways.clear();
    this.adj.clear();
    this.load.clear();
    for (const l of this.lines.values()) for (const id of [l.a, l.b]) (this.adj.get(id) ?? this.adj.set(id, []).get(id)!).push(l);
    for (const c of this.cells) {
      const k = c.line.id + (c.dir > 0 ? '>' : '<');
      this.load.set(k, (this.load.get(k) ?? 0) + 1);
    }
  }

  // ------------------------------------------------------------------ time

  recall(c: Cell): void {
    if (c.full) {
      c.to.coming[c.cargo]--;
      if (this.host) this.host.has[c.cargo]++;
    }
    c.src.home++;
    this.cells.splice(this.cells.indexOf(c), 1);
  }
  private lastSurvey = -1;
  step(dt: number): void {
    if (this.lastSurvey < 0 || this.g.t - this.lastSurvey > 0.7) {
      this.lastSurvey = this.g.t;
      this.survey();
    }
    for (const n of this.organs) {
      let dry = false;
      for (const c of CARGO) if (this.uses(n, c)) {
        n.has[c] = Math.max(0, n.has[c] - this.g.rate(this, n, c) * dt);
        dry ||= n.has[c] <= 0;
      }
      if (!dry) n.wet += dt;
      const before = n.alarm;
      n.alarm = Math.max(0, n.alarm + (dry ? dt / DRY : -dt / 5));
      if (!before && n.alarm) this.g.events.push({ t: 'warn', node: n, net: this });
      // inside an organ a dry part only stops working; in the body it is an emergency
      if (this.host || this.id !== 'body') n.alarm = Math.min(n.alarm, 0.99);
      else if (n.alarm >= 1) this.g.faint(n);
    }
    this.send();
    this.move(dt);
  }
  /** How full, from 0 to 1. */
  level(n: Node, c: Cargo): number {
    return n.has[c] / FULL[c];
  }
  /** Does this use this at all, now? */
  uses(n: Node, c: Cargo): boolean {
    return c === 'air' ? n.site!.sweet < 1 : this.g.sugarOn && n.site!.sweet > 0;
  }
  /** The one that runs out first. */
  short(n: Node): Cargo {
    if (!this.uses(n, 'air')) return 'sugar';
    return this.uses(n, 'sugar') && this.level(n, 'sugar') < this.level(n, 'air') ? 'sugar' : 'air';
  }
  /** The organ around this network keeps the last quarter of its tank for itself. */
  supply(c: Cargo): boolean {
    return !this.host || this.host.has[c] > FULL[c] * 0.25 + 1;
  }

  private send(): void {
    // the emptiest tank goes first
    const list: { n: Node; c: Cargo; k: number }[] = [];
    for (const n of this.organs) for (const c of CARGO)
      if (this.uses(n, c) && n.has[c] + n.coming[c] <= FULL[c] - 1) list.push({ n, c, k: (n.has[c] + n.coming[c]) / FULL[c] });
    list.sort((a, b) => a.k - b.k);
    for (const { n, c } of list) {
      const f = this.field(n);
      let best: Node | null = null;
      let d = 1e9;
      for (const s of this.nodes.values()) {
        if (s.kind !== 'source' || s.cargo !== c || s.home < 1 || !this.supply(c) || s.emit > this.g.t) continue;
        const x = f.get(s.id);
        if (x?.line && x.d < d) {
          d = x.d;
          best = s;
        }
      }
      if (!best) continue;
      const line = f.get(best.id)!.line!;
      const dir = line.a === best.id ? 1 : -1;
      if (!this.roomAt(line, dir)) continue;
      this.cells.push({ id: this.n++, src: best, cargo: c, full: true, line, dir, s: 0, wait: 0, to: n });
      n.coming[c]++;
      best.home--;
      if (this.host) this.host.has[c]--;
      best.emit = this.g.t + (this.g.racing > 0 ? 0.07 : 0.13);
    }
  }
  private roomAt(l: Line, dir: 1 | -1): boolean {
    const g = l.wide ? GAP / 2 : GAP;
    for (const c of this.cells) if (c.line === l && c.dir === dir && c.s < g) return false;
    return true;
  }

  private move(dt: number): void {
    const lanes = new Map<string, Cell[]>();
    for (const c of this.cells) {
      const k = c.line.id + (c.dir > 0 ? '>' : '<');
      (lanes.get(k) ?? lanes.set(k, []).get(k)!).push(c);
    }
    const fast = this.g.racing > 0 ? 1.8 : 1;
    for (const l of this.lines.values()) l.busy *= Math.exp(-dt / 5);
    const gone: Cell[] = [];
    for (const lane of lanes.values()) {
      lane.sort((a, b) => b.s - a.s);
      let ahead = 1e9;
      for (const c of lane) {
        const l = c.line;
        const g = l.wide ? GAP / 2 : GAP;
        let s = Math.min(l.len, c.s + SPEED * fast * (l.wide ? 1.35 : 1) * dt);
        if (l.clot > 4 && c.s < l.len / 2) s = Math.min(s, Math.max(c.s, l.len / 2 - 2));
        s = Math.max(c.s, Math.min(s, ahead - g));
        const stuck = s - c.s < SPEED * dt * 0.3;
        c.wait = stuck ? c.wait + dt : 0;
        if (stuck) l.busy += dt;
        c.s = s;
        ahead = s;
        if (s < l.len - 0.01) continue;
        const at = this.nodes.get(c.dir > 0 ? l.b : l.a)!;
        if (at === c.to) {
          if (!c.full) {
            gone.push(c);
            continue;
          }
          at.coming[c.cargo]--;
          at.has[c.cargo] = Math.min(FULL[c.cargo], at.has[c.cargo] + 1);
          at.fed = this.g.t;
          c.full = false;
          c.to = c.src;
          this.g.delivered(this, at, c.cargo);
        }
        if (at.free > this.g.t) continue;
        const go = this.field(c.to).get(at.id)?.line;
        if (!go) {
          gone.push(c);
          continue;
        }
        const dir = go.a === at.id ? 1 : -1;
        // after a long wait cells squeeze in, so a ring can never lock up for good
        if (!this.roomAt(go, dir) && c.wait < 3) continue;
        at.free = this.g.t + this.pass(at, l.wide);
        c.line = go;
        c.dir = dir;
        c.s = 0;
        c.wait = 0;
        ahead = 1e9;
      }
    }
    for (const c of gone) this.recall(c);
    const line = new Map<string, number>();
    for (const c of this.cells) if (c.wait > 0.12) {
      const at = c.dir > 0 ? c.line.b : c.line.a;
      line.set(at, (line.get(at) ?? 0) + 1);
    }
    for (const n of this.nodes.values()) n.queue += ((line.get(n.id) ?? 0) - n.queue) * Math.min(1, dt / 1.2);
  }

  /** Can this cargo get here at all? */
  reaches(n: Node, cargo: Cargo): boolean {
    const f = this.field(n);
    return [...this.nodes.values()].some((s) => s.kind === 'source' && s.cargo === cargo && f.has(s.id));
  }
  /** The way from the source that feeds an organ, and the stop on it with the longest line. */
  route(n: Node, cargo: Cargo): { lines: Line[]; slow: Node | null } {
    const f = this.field(n);
    const from = [...this.nodes.values()].filter((s) => s.kind === 'source' && s.cargo === cargo && f.has(s.id)).sort((a, b) => f.get(a.id)!.d - f.get(b.id)!.d)[0];
    const lines: Line[] = [];
    let slow: Node | null = null;
    for (let at = from; at && at !== n;) {
      const l = f.get(at.id)!.line!;
      lines.push(l);
      if (at.queue > 1 && at.queue > (slow?.queue ?? 0)) slow = at;
      at = this.nodes.get(l.a === at.id ? l.b : l.a)!;
      if (lines.length > 99) break;
    }
    return { lines, slow };
  }
  /** Why an organ is in trouble, in a few words. */
  why(n: Node): 'air' | 'sugar' | 'cells' | 'sugarcells' | 'crowd' | 'host' {
    for (const c of CARGO) if (this.uses(n, c) && !this.reaches(n, c)) return c;
    const c = this.short(n);
    if (!this.supply(c)) return 'host';
    if (n.coming[c] < 2 && ![...this.nodes.values()].some((s) => s.cargo === c && s.home > 0)) return c === 'air' ? 'cells' : 'sugarcells';
    return 'crowd';
  }
}
