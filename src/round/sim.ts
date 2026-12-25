import { dist, nearest, pathLength, type Pt } from '../sim/geom';
import type { Body, Happening, Site } from './bodies';

/**
 * One round. Every organ is a tank that runs empty: air in all of them, sugar in some. Blood cells leave a
 * source, take the quickest way through the vessels, fill the tank a little, and come back. Every stop and
 * junction lets cells through one by one, so sharing a vessel is cheap and slow, and a vessel of its own is
 * dear and quick.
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
export type Prize = 'wide' | 'air' | 'sugar' | 'vessel' | 'heart' | 'rush';
export interface Item { wide: number; heart: number }
export type Ev = { t: 'fed'; node: Node; cargo: Cargo } | { t: 'wake'; node: Node; linked: boolean } | { t: 'clot'; line: Line } | { t: 'flush' } | { t: 'dawn' } | { t: 'rush' } | { t: 'faint'; node: Node } | { t: 'warn'; node: Node } | { t: 'event' } | { t: 'night' };

export const DAY = 46;
const NIGHT = 36;
/** How many cells fill a tank. */
export const FULL: Record<Cargo, number> = { air: 8, sugar: 5 };
const SPEED = 30;
const GAP = 3.4;
const PASS = 0.36;
/** Seconds that an organ can stay dry. */
export const DRY = 12;

/** How close a vessel comes before it touches, in cm. */
export const touch = (n: Node): number => (n.kind === 'source' ? 6.6 : n.kind === 'organ' ? 4.3 : 2.6);

export class Round {
  t = 0;
  day = 1;
  /** Seconds into this day. */
  clock = 0;
  started = false;
  over: Node | null = null;
  /** The two prizes of this morning. The round waits until one is taken. */
  choice: Prize[] | null = null;
  score = 0;
  nodes = new Map<string, Node>();
  lines = new Map<string, Line>();
  cells: Cell[] = [];
  /** Vessel that is left, in cm. */
  stock: number;
  items: Item = { wide: 0, heart: 0 };
  /** 0..1: at 1 the heart can race. */
  charge = 0;
  racing = 0;
  chargeRate = 1;
  sugarOn = false;
  /** The first morning goes one step at a time until the basics are done. */
  intro: boolean;
  events: Ev[] = [];
  history: { t: number; lines: { pts: Pt[]; wide: boolean }[]; nodes: Pt[] }[] = [];
  happening: Happening;
  private queue: Site[];
  private nextWake = 9e9;
  private n = 0;
  private lastClot = 0;

  /** With lessons, every day of the first round brings one new thing. Without, everything is there at once. */
  constructor(readonly body: Body, readonly rnd: () => number = Math.random, readonly lessons = false) {
    this.intro = lessons;
    this.stock = body.stock;
    body.hearts.forEach((p, i) => this.source('heart' + i, p, 'air', 9));
    this.happening = body.days[0]!;
    // the first two are fixed so the start always teaches the same; the rest comes in any order, near before far
    const rest = body.sites.filter((s) => !body.first.includes(s.id));
    const key = new Map(rest.map((s) => [s, Math.min(...body.hearts.map((h) => dist(h, s.p))) + rnd() * 85]));
    rest.sort((a, b) => key.get(a)! - key.get(b)!);
    this.queue = [...body.first.map((id) => body.sites.find((s) => s.id === id)!), ...rest];
    this.wake();
  }

  private node(id: string, kind: Node['kind'], p: Pt): Node {
    const n: Node = { id, kind, p, fleet: 0, home: 0, has: { air: 0, sugar: 0 }, coming: { air: 0, sugar: 0 }, born: this.t, alarm: 0, queue: 0, free: 0, emit: 0, fed: -9 };
    this.nodes.set(id, n);
    return n;
  }
  private source(id: string, p: Pt, cargo: Cargo, fleet: number): Node {
    const n = this.node(id, 'source', p);
    Object.assign(n, { cargo, fleet, home: fleet });
    return n;
  }
  private wake(): Node | null {
    const s = this.queue.shift();
    if (!s) return null;
    const n = this.node(s.id, 'organ', s.p);
    n.site = s;
    n.has = { air: FULL.air * (this.intro ? 0.45 : 0.75), sugar: FULL.sugar * 0.75 };
    this.events.push({ t: 'wake', node: n, linked: this.catch(n) });
    return n;
  }
  get organs(): Node[] {
    return [...this.nodes.values()].filter((n) => n.kind === 'organ');
  }
  get night(): boolean {
    return this.clock > NIGHT;
  }
  /** The part of the day in which today's happening asks more. */
  get busy(): boolean {
    return this.clock > 8 && this.clock < NIGHT - 2 && this.day > 1;
  }
  factor(s: Site): number {
    return this.busy ? 1 + this.happening.groups.filter((g) => g === s.group).length : 1;
  }

  // ------------------------------------------------------------------ building

  linesOf(id: string): Line[] {
    return [...this.lines.values()].filter((l) => l.a === id || l.b === id);
  }
  /** Draw from a to b. A new end on a vessel must have been made with `join` first. */
  add(a: string, b: string, pts: Pt[]): Line | null {
    const len = pathLength(pts);
    if (a === b || len > this.stock) return null;
    const l: Line = { id: 'l' + this.n++, a, b, pts, len, wide: 0, busy: 0, clot: 0 };
    this.lines.set(l.id, l);
    this.stock -= len;
    this.started = true;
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
  private catch(n: Node): boolean {
    this.thread(n, [...this.lines.values()]);
    if (!this.linesOf(n.id).length) return false;
    this.changed();
    return true;
  }
  /** Put a junction on a vessel, or let it run through a stop that is already there. */
  join(l: Line, at: Pt, stop?: Node): Node {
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
    this.stock = Math.max(0, this.stock + l.len - one.len - two.len);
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
    this.stock += l.len;
    if (l.wide && ![...this.lines.values()].some((x) => x.wide === l.wide)) this.items.wide++;
    for (const c of this.cells.filter((c) => c.line === l)) this.recall(c);
    for (const id of [l.a, l.b]) this.tidy(id);
    this.changed();
  }
  /** A junction with two lines left is no junction any more. */
  tidy(id: string): void {
    const n = this.nodes.get(id);
    if (!n || n.kind !== 'join') return;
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
    if (x.wide !== y.wide && ![...this.lines.values()].some((l) => l !== y && l.wide === y.wide)) this.items.wide++;
    this.lines.delete(x.id);
    this.lines.delete(y.id);
    this.lines.set(m.id, m);
    this.nodes.delete(id);
  }
  widen(l: Line): boolean {
    if (l.wide || !this.items.wide) return false;
    this.items.wide--;
    l.wide = ++this.n;
    this.changed();
    return true;
  }
  /** Grow an extra heart, on a junction or anywhere on a vessel. */
  heart(at: Node | { line: Line; at: Pt }): boolean {
    if (!this.items.heart || ('kind' in at && at.kind !== 'join')) return false;
    const n = 'kind' in at ? at : this.join(at.line, at.at);
    this.items.heart--;
    Object.assign(n, { kind: 'source', cargo: 'air', fleet: 5, home: 5 });
    this.changed();
    return true;
  }
  race(): boolean {
    if (this.charge < 1 || this.racing > 0) return false;
    this.charge = 0;
    this.racing = 8;
    for (const l of this.lines.values()) if (l.clot) l.clot = 0;
    this.events.push({ t: 'rush' });
    return true;
  }
  private changed(): void {
    this.ways.clear();
    this.history.push({ t: this.t, lines: [...this.lines.values()].map((l) => ({ pts: l.pts, wide: !!l.wide })), nodes: [...this.nodes.values()].filter((n) => n.kind !== 'join').map((n) => n.p) });
  }

  // ------------------------------------------------------------------ finding the way

  private ways = new Map<string, Map<string, { d: number; line: Line | null }>>();
  /** How long a stop holds a cell. */
  pass(n: Node, wide: boolean | number): number {
    const k = this.linesOf(n.id).length;
    const base = n.kind === 'join' ? (k > 2 ? PASS : 0) : k > 1 ? PASS * 0.85 : 0.1;
    return base * (wide ? 0.6 : 1) * (this.racing > 0 ? 0.5 : 1);
  }
  /** Shortest time from everywhere to `to`, with the line to take first. Traffic counts, so it is refreshed. */
  private field(to: Node): Map<string, { d: number; line: Line | null }> {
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

  private recall(c: Cell): void {
    if (c.full) c.to.coming[c.cargo]--;
    c.src.home++;
    this.cells.splice(this.cells.indexOf(c), 1);
  }
  private lastSurvey = -1;

  step(dt: number): void {
    if (!this.started || this.over || this.choice) return;
    this.t += dt;
    const was = this.clock;
    this.clock += dt;
    if (was <= 8 && this.clock > 8 && this.day > 1) this.events.push({ t: 'event' });
    if (was <= NIGHT && this.clock > NIGHT) this.events.push({ t: 'night' });
    this.racing = Math.max(0, this.racing - dt);
    if (this.ways.size === 0 || this.t - this.lastSurvey > 0.7) {
      this.lastSurvey = this.t;
      this.survey();
    }
    this.growBody();
    this.ask(dt);
    this.send();
    this.move(dt);
    this.clots(dt);
    if (this.clock >= DAY) this.dawn();
  }

  /** From which day something plays a part. */
  has(what: 'sugar' | 'wide' | 'race' | 'clot' | 'heart'): boolean {
    const from = this.lessons ? { sugar: 2, wide: 3, race: 4, clot: 5, heart: 6 } : { sugar: 1, wide: 2, race: 1, clot: 3, heart: 4 };
    return this.day >= from[what];
  }
  private growBody(): void {
    const linked = (n: Node): boolean => (this.adj.get(n.id)?.length ?? 0) > 0;
    if (this.intro) {
      const o = this.organs;
      // the first morning waits for you: one new thing after the other
      if (o.length === 1 && this.level(o[0]!, 'air') > 0.8) this.wake();
      else if (o.length === 2 && linked(o[1]!) && this.level(o[1]!, 'air') > 0.7) {
        this.intro = false;
        this.nextWake = this.t + 5;
      }
      if (this.intro) this.clock = Math.min(this.clock, 10);
    } else if (this.nextWake > 1e9) this.nextWake = this.t + 3;
    if (!this.sugarOn && this.has('sugar') && this.clock > (this.day === 1 ? 9 : 1.5)) {
      this.sugarOn = true;
      const st = this.source('stomach', this.body.stomach, 'sugar', 5);
      this.stock += 40;
      this.events.push({ t: 'wake', node: st, linked: this.catch(st) });
      this.nextWake = Math.max(this.nextWake, this.t + 9);
    }
    if (this.t >= this.nextWake && !this.night) {
      this.wake();
      this.nextWake = this.t + Math.max(10, 16 - this.day * 0.8);
    }
  }

  /** How full, from 0 to 1. */
  level(n: Node, c: Cargo): number {
    return n.has[c] / FULL[c];
  }
  /** Does this organ use this at all, now? */
  uses(n: Node, c: Cargo): boolean {
    return c === 'air' || (this.sugarOn && n.site!.sweet > 0);
  }
  /** Cells that an organ uses each second. */
  rate(n: Node, c: Cargo): number {
    const s = n.site!;
    const pace = (0.15 + 0.012 * (this.day - 1) + 0.04 * Math.max(0, this.day - 7)) * (this.night ? 0.25 : 1) * this.factor(s);
    const sweet = this.uses(n, 'sugar') ? s.sweet : 0;
    return pace * (c === 'sugar' ? sweet : 1 - sweet);
  }
  /** The one that runs out first. */
  short(n: Node): Cargo {
    return this.uses(n, 'sugar') && this.level(n, 'sugar') < this.level(n, 'air') ? 'sugar' : 'air';
  }
  private ask(dt: number): void {
    for (const n of this.organs) {
      let dry = false;
      for (const c of ['air', 'sugar'] as const) if (this.uses(n, c)) {
        n.has[c] = Math.max(this.intro ? FULL[c] * 0.15 : 0, n.has[c] - this.rate(n, c) * dt);
        dry ||= n.has[c] <= 0;
      }
      const before = n.alarm;
      n.alarm = Math.max(0, n.alarm + (dry ? dt / DRY : -dt / 5));
      if (!before && n.alarm) this.events.push({ t: 'warn', node: n });
      if (n.alarm >= 1) {
        this.over = n;
        this.events.push({ t: 'faint', node: n });
        return;
      }
    }
  }

  private send(): void {
    // the emptiest tank goes first
    const list: { n: Node; c: Cargo; k: number }[] = [];
    for (const n of this.organs) for (const c of ['air', 'sugar'] as const)
      if (this.uses(n, c) && n.has[c] + n.coming[c] <= FULL[c] - 1) list.push({ n, c, k: (n.has[c] + n.coming[c]) / FULL[c] });
    list.sort((a, b) => a.k - b.k);
    for (const { n, c } of list) {
      const f = this.field(n);
      let best: Node | null = null;
      let d = 1e9;
      for (const s of this.nodes.values()) {
        if (s.kind !== 'source' || s.cargo !== c || !s.home || s.emit > this.t) continue;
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
      best.emit = this.t + (this.racing > 0 ? 0.07 : 0.13);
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
    const fast = this.racing > 0 ? 1.8 : 1;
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
          at.fed = this.t;
          c.full = false;
          c.to = c.src;
          this.score++;
          if (this.racing <= 0 && this.has('race')) this.charge = Math.min(1, this.charge + (0.028 / (1 + this.day * 0.12)) * this.chargeRate);
          this.events.push({ t: 'fed', node: at, cargo: c.cargo });
        }
        if (at.free > this.t) continue;
        const go = this.field(c.to).get(at.id)?.line;
        if (!go) {
          gone.push(c);
          continue;
        }
        const dir = go.a === at.id ? 1 : -1;
        // after a long wait cells squeeze in, so a ring can never lock up for good
        if (!this.roomAt(go, dir) && c.wait < 3) continue;
        at.free = this.t + this.pass(at, l.wide);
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

  /** From the third day blood that stands still too long can clot. */
  private clots(dt: number): void {
    for (const l of this.lines.values()) if (l.clot) {
      l.clot += dt;
      if (l.clot > 22) l.clot = 0;
    }
    if (!this.has('clot') || this.night || this.t - this.lastClot < 38) return;
    const worst = [...this.lines.values()].filter((l) => l.len > 9).sort((a, b) => b.busy - a.busy)[0];
    if (!worst || worst.busy < 2.5) return;
    worst.clot = 0.01;
    this.lastClot = this.t;
    this.events.push({ t: 'clot', line: worst });
  }

  private dawn(): void {
    this.clock = 0;
    this.day++;
    this.nextWake = Math.min(this.nextWake, this.t + 6);
    this.stock += this.body.more;
    // the body makes a little new blood every night
    for (const n of this.nodes.values()) if (n.id === 'heart0' || (n.id === 'stomach' && this.day % 2)) {
      n.fleet += 2;
      n.home += 2;
    }
    const d = this.body.days;
    this.happening = this.day <= d.length ? d[this.day - 1]! : d[1 + Math.floor(this.rnd() * (d.length - 1))]!;
    const bag: Prize[] = ['air', 'vessel'];
    if (this.sugarOn) bag.push('sugar');
    if (this.has('wide')) bag.push('wide');
    if (this.has('race')) bag.push('rush');
    if (this.has('heart')) bag.push('heart', 'heart');
    // the morning that explains waiting in line also offers the cure
    const wide = this.day === (this.lessons ? 3 : 2);
    const a = wide ? 'wide' : bag[Math.floor(this.rnd() * bag.length)]!;
    const rest = bag.filter((x) => x !== a);
    this.choice = [a, wide ? 'air' : rest[Math.floor(this.rnd() * rest.length)]!];
    this.events.push({ t: 'dawn' });
  }
  take(p: Prize): void {
    this.choice = null;
    if (p === 'wide') this.items.wide += 2;
    else if (p === 'heart') this.items.heart++;
    else if (p === 'vessel') this.stock += 80;
    else if (p === 'rush') {
      this.chargeRate *= 1.6;
      this.charge = 1;
    } else {
      const n = this.nodes.get(p === 'air' ? 'heart0' : 'stomach')!;
      const more = p === 'air' ? 4 : 3;
      n.fleet += more;
      n.home += more;
    }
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
  why(n: Node): 'air' | 'sugar' | 'cells' | 'sugarcells' | 'crowd' {
    for (const c of ['air', 'sugar'] as const) if (this.uses(n, c) && !this.reaches(n, c)) return c;
    const c = this.short(n);
    if (n.coming[c] < 2 && ![...this.nodes.values()].some((s) => s.cargo === c && s.home)) return c === 'air' ? 'cells' : 'sugarcells';
    return 'crowd';
  }
}
