import { dist, type Pt } from '../sim/geom';
import type { Body, Happening, Site } from './bodies';
import { insideOf, JOBS, jobOf, type Job } from './inside';
import { CARGO, FULL, Net, type Cargo, type Line, type Node } from './net';
import { bodySpace, organSpace } from './space';

/**
 * The long game. A day has two halves. First you plan: time stands still, and you build and spend energy as
 * long as you like. Then the day runs, and shows whether the plan holds. Organs can be opened, and then have a
 * network of their own inside that draws from the organ's tank. The better its parts are fed, the better the
 * organ does its job for the whole body.
 */
export type Offer = 'wide' | 'air' | 'sugar' | 'vessel' | 'heart';
export type Ev = { t: 'fed'; node: Node; cargo: Cargo; net: Net } | { t: 'wake'; node: Node; linked: boolean } | { t: 'clot'; line: Line } | { t: 'evening' } | { t: 'rush' } | { t: 'faint'; node: Node } | { t: 'warn'; node: Node; net: Net } | { t: 'event' };
export interface Report { energy: { text: string; n: number }[]; jobs: { organ: string; job: Job; parts: number; of: number }[]; total: number; vessel: number }
export interface Ahead { day: number; what: Happening; wakes: string[] }

export const DAY = 44;
export const LIVES = 3;
/** What it costs to open an organ, and then to let its inside grow, twice. */
export const OPEN = [5, 9, 14];

export class Round {
  t = 0;
  day = 1;
  /** Seconds into this day. */
  clock = 0;
  phase: 'plan' | 'day' = 'plan';
  over: Node | null = null;
  lives = LIVES;
  score = 0;
  energy = 0;
  /** Vessel that is left, in cm. */
  stock: number;
  items = { wide: 0, heart: 0 };
  wides = 0;
  bought: Record<Offer, number> = { wide: 0, air: 0, sugar: 0, vessel: 0, heart: 0 };
  /** 0..1: at 1 the heart can race. */
  charge = 0;
  racing = 0;
  sugarOn = false;
  events: Ev[] = [];
  history: { t: number; lines: { pts: Pt[]; wide: boolean }[] }[] = [];
  body: Net;
  /** The insides of the organs that have been opened, and how far each has grown: 1, 2 or 3. */
  inside = new Map<string, Net>();
  grown = new Map<string, number>();
  /** Parts per organ that did their job yesterday. */
  works = new Map<string, number>();
  plan: Happening[] = [];
  queue: Site[] = [];
  report: Report | null = null;
  private lastClot = 0;

  constructor(readonly map: Body, readonly rnd: () => number = Math.random, readonly lessons = false, saved?: Saved) {
    this.stock = map.stock;
    this.body = new Net(this, 'body', bodySpace(), 1, null);
    if (saved) {
      this.load(saved);
      return;
    }
    this.body.source('heart0', map.hearts[0]!, 'air', 8);
    // the first two are fixed so the start always teaches the same; the rest comes in any order, near before far
    const rest = map.sites.filter((s) => !map.first.includes(s.id));
    const key = new Map(rest.map((s) => [s, dist(map.hearts[0]!, s.p) + rnd() * 70]));
    rest.sort((a, b) => key.get(a)! - key.get(b)!);
    this.queue = [...map.first.map((id) => map.sites.find((s) => s.id === id)!), ...rest];
    this.foresee(12);
    for (let i = 0; i < 2; i++) this.wake();
  }

  // ------------------------------------------------------------------ the plan

  private foresee(days: number): void {
    const d = this.map.days;
    while (this.plan.length < days) {
      const i = this.plan.length;
      let next = i < d.length ? d[i]! : d[1 + Math.floor(this.rnd() * (d.length - 1))]!;
      if (i >= d.length && next === this.plan[i - 1]) next = d[1 + (d.indexOf(next) % (d.length - 1))]!;
      this.plan.push(next);
    }
  }
  get happening(): Happening {
    return this.plan[this.day - 1]!;
  }
  /** Who wakes up on the morning of a day. */
  private waking(day: number): number {
    return day === 1 ? 2 : day % 2 ? 2 : 1;
  }
  /** What you can know about the days to come. A well fed brain looks further ahead. */
  ahead(): Ahead[] {
    const out: Ahead[] = [];
    let q = 0;
    const far = 1 + (this.works.get('brain') ?? 0);
    this.foresee(this.day + far);
    for (let day = this.day + 1; day <= this.day + far; day++) {
      const k = this.waking(day);
      out.push({ day, what: this.plan[day - 1]!, wakes: this.queue.slice(q, q + k).map((s) => s.name) });
      q += k;
    }
    return out;
  }
  /** From which day something plays a part. */
  has(what: 'grow' | 'inside' | 'race' | 'clot'): boolean {
    const from = this.lessons ? { grow: 2, inside: 3, race: 5, clot: 6 } : { grow: 1, inside: 1, race: 2, clot: 4 };
    return this.day >= from[what];
  }
  private wake(): void {
    const s = this.queue.shift();
    if (!s) return;
    const n = this.body.node(s.id, 'organ', s.p);
    n.site = s;
    n.has = { air: FULL.air * 0.7, sugar: FULL.sugar * 0.7 };
    this.events.push({ t: 'wake', node: n, linked: this.body.catch(n) });
  }
  start(): void {
    if (this.phase === 'day') return;
    this.phase = 'day';
    this.clock = 0;
    this.report = null;
    for (const net of this.nets) for (const n of net.organs) n.wet = 0;
  }
  get nets(): Net[] {
    return [this.body, ...this.inside.values()];
  }

  // ------------------------------------------------------------------ how much things use

  factor(s: Site): number {
    return this.phase === 'plan' || this.clock > 5 ? 1 + this.happening.groups.filter((g) => g === s.group).length : 1;
  }
  /** Cells that a tank loses each second. */
  rate(net: Net, n: Node, c: Cargo): number {
    const s = n.site!;
    const late = 1 + 0.05 * (this.day - 1) + 0.09 * Math.max(0, this.day - 12);
    const liver = 1 - 0.05 * (this.works.get('liver') ?? 0);
    const base = net === this.body ? 0.085 * (this.inside.has(n.id) ? 0.7 : 1) : 0.026;
    const pace = base * late * liver * this.factor(s);
    const sweet = net.uses(n, 'sugar') ? s.sweet : 0;
    return pace * (c === 'sugar' ? sweet : 1 - sweet);
  }
  /** What the inside takes out of an organ's tank on top of its own use. */
  drawn(n: Node): number {
    const net = this.inside.get(n.id);
    return net ? net.organs.reduce((s, p) => s + CARGO.reduce((q, c) => q + (net.uses(p, c) ? this.rate(net, p, c) : 0), 0), 0) : 0;
  }

  // ------------------------------------------------------------------ time

  step(dt: number): void {
    if (this.phase !== 'day' || this.over) return;
    this.t += dt;
    const was = this.clock;
    this.clock += dt;
    if (was <= 5 && this.clock > 5 && this.happening.groups.length) this.events.push({ t: 'event' });
    this.racing = Math.max(0, this.racing - dt);
    for (const net of this.nets) net.step(dt);
    this.clots(dt);
    if (this.clock >= DAY && !this.over) this.evening();
  }
  delivered(net: Net, node: Node, cargo: Cargo): void {
    if (net === this.body) {
      this.score++;
      if (this.racing <= 0 && this.has('race')) this.charge = Math.min(1, this.charge + 0.022 / (1 + this.day * 0.06));
    }
    this.events.push({ t: 'fed', node, cargo, net });
  }
  /** An organ that stays dry too long faints. That costs one of three lives. */
  faint(n: Node): void {
    this.lives--;
    this.events.push({ t: 'faint', node: n });
    if (this.lives <= 0) {
      this.over = n;
      return;
    }
    n.alarm = 0;
    for (const c of CARGO) n.has[c] = Math.max(n.has[c], FULL[c] * 0.5);
  }
  race(): boolean {
    if (this.charge < 1 || this.racing > 0 || this.phase !== 'day') return false;
    this.charge = 0;
    this.racing = 8;
    for (const l of this.body.lines.values()) l.clot = 0;
    this.events.push({ t: 'rush' });
    return true;
  }
  /** Blood that stands still too long can clot. */
  private clots(dt: number): void {
    for (const l of this.body.lines.values()) if (l.clot) {
      l.clot += dt;
      if (l.clot > 18) l.clot = 0;
    }
    if (!this.has('clot') || this.t - this.lastClot < 40) return;
    const worst = [...this.body.lines.values()].filter((l) => l.len > 9).sort((a, b) => b.busy - a.busy)[0];
    if (!worst || worst.busy < 2.5) return;
    worst.clot = 0.01;
    this.lastClot = this.t;
    this.events.push({ t: 'clot', line: worst });
  }
  remember(): void {
    this.history.push({ t: this.t + this.history.length * 0.01, lines: [...this.body.lines.values()].map((l) => ({ pts: l.pts, wide: !!l.wide })) });
    if (this.history.length > 400) this.history.splice(1, 1);
  }

  /** The day is over: count what went well, let the jobs pay out, and wake up what comes next. */
  private evening(): void {
    for (const net of this.nets) {
      for (const c of [...net.cells]) net.recall(c);
      for (const n of net.nodes.values()) Object.assign(n, { queue: 0, free: 0, emit: 0 });
      for (const l of net.lines.values()) Object.assign(l, { busy: 0, clot: 0 });
    }
    this.racing = 0;
    const well = (net: Net, n: Node): boolean => n.wet >= DAY * 0.85 && CARGO.every((c) => !net.uses(n, c) || net.reaches(n, c));
    const fine = this.body.organs.filter((n) => well(this.body, n)).length;
    const energy = [{ text: 'The body made it through the day', n: 3 }, { text: `${fine} of ${this.body.organs.length} organs never ran dry`, n: Math.ceil(fine / 2) }];
    const jobs: Report['jobs'] = [];
    const before = { air: this.works.get('heart0') ?? 0, sugar: this.works.get('stomach') ?? 0 };
    let strong = 0;
    for (const [id, net] of this.inside) {
      const parts = net.organs.filter((n) => well(net, n)).length;
      this.works.set(id, parts);
      const job = jobOf(id);
      jobs.push({ organ: id, job, parts, of: net.organs.length });
      if (job === 'energy') strong += parts;
    }
    if (strong) energy.push({ text: 'Strong muscles', n: strong });
    const vessel = this.map.more + 12 * (this.works.get('gut') ?? 0);
    this.more('heart0', ((this.works.get('heart0') ?? 0) - before.air) * 2);
    this.more('stomach', (this.works.get('stomach') ?? 0) - before.sugar);
    const total = energy.reduce((s, e) => s + e.n, 0);
    this.energy += total;
    this.stock += vessel;
    this.report = { energy, jobs, total, vessel };
    this.day++;
    this.clock = 0;
    this.phase = 'plan';
    this.foresee(this.day + 8);
    if (this.day === 2) {
      this.sugarOn = true;
      const st = this.body.source('stomach', this.map.stomach, 'sugar', 5);
      this.stock += 30;
      this.events.push({ t: 'wake', node: st, linked: this.body.catch(st) });
    }
    for (let i = this.waking(this.day); i > 0; i--) this.wake();
    this.events.push({ t: 'evening' });
  }
  private more(id: string, n: number): void {
    const s = this.body.nodes.get(id);
    if (!s) return;
    s.fleet += n;
    s.home += n;
  }

  // ------------------------------------------------------------------ spending energy

  price(o: Offer): number {
    const n = this.bought[o];
    return o === 'heart' ? 14 + 8 * n : o === 'vessel' ? 3 + Math.floor(n / 3) : 3 + Math.floor(n / 2);
  }
  buy(o: Offer): boolean {
    if (this.energy < this.price(o) || (o === 'sugar' && !this.sugarOn)) return false;
    this.energy -= this.price(o);
    this.bought[o]++;
    if (o === 'wide' || o === 'heart') this.items[o]++;
    else if (o === 'vessel') this.stock += 50;
    else this.more(o === 'air' ? 'heart0' : 'stomach', 2);
    return true;
  }
  /** What the next step inside an organ costs, or null if it is fully grown. */
  openPrice(id: string): number | null {
    const g = this.grown.get(id) ?? 0;
    if (id === 'heart0' && g === 0 && this.lessons) return 0;
    return OPEN[g] ?? null;
  }
  canOpen(id: string): boolean {
    const n = this.body.nodes.get(id);
    return !!n && (n.kind === 'organ' || id === 'heart0' || id === 'stomach');
  }
  openUp(id: string): boolean {
    const price = this.openPrice(id);
    if (price === null || price > this.energy || !this.canOpen(id)) return false;
    this.energy -= price;
    this.grow(id, (this.grown.get(id) ?? 0) + 1);
    return true;
  }
  private grow(id: string, level: number): Net {
    this.grown.set(id, level);
    let net = this.inside.get(id);
    const host = this.body.nodes.get(id)!;
    const plan = insideOf(id, host.site, level);
    if (!net) {
      net = new Net(this, id, organSpace, 0.4, host.kind === 'organ' ? host : null);
      this.inside.set(id, net);
      if (plan.air) net.source('air', plan.air, 'air', 6);
      if (plan.sugar) net.source('sugar', plan.sugar, 'sugar', 4);
    }
    for (const s of plan.sites) if (!net.nodes.has(s.id)) {
      const n = net.node(s.id, 'organ', s.p);
      n.site = s;
      n.has = { air: FULL.air * 0.25, sugar: FULL.sugar * 0.3 };
      net.catch(n);
    }
    return net;
  }
  /** Grow an extra heart, on a junction or anywhere on a vessel in the body. */
  heart(at: Node | { line: Line; at: Pt }): boolean {
    if (!this.items.heart || ('kind' in at && at.kind !== 'join')) return false;
    const n = 'kind' in at ? at : this.body.join(at.line, at.at);
    this.items.heart--;
    Object.assign(n, { kind: 'source', cargo: 'air', fleet: 6, home: 6 });
    this.body.changed();
    return true;
  }

  // ------------------------------------------------------------------ keeping it

  /** Only between days, when every cell is home. */
  save(): Saved {
    const net = (n: Net): SavedNet => ({ id: n.id, n: n.n, nodes: [...n.nodes.values()].map((x) => ({ ...x, site: undefined })), lines: [...n.lines.values()] });
    return {
      v: 1, day: this.day, lives: this.lives, score: this.score, energy: this.energy, stock: this.stock, items: { ...this.items }, wides: this.wides, bought: { ...this.bought }, charge: this.charge, t: this.t,
      sugarOn: this.sugarOn, lessons: this.lessons, plan: this.plan.map((p) => this.map.days.indexOf(p)), queue: this.queue.map((s) => s.id), grown: [...this.grown], works: [...this.works], body: net(this.body), inside: [...this.inside.values()].map(net),
    };
  }
  private load(s: Saved): void {
    const { day, lives, score, energy, stock, items, wides, bought, charge, t, sugarOn } = s;
    Object.assign(this, { day, lives, score, energy, stock, items: { ...items }, wides, bought: { ...bought }, charge, t, sugarOn });
    this.plan = s.plan.map((i) => this.map.days[i]!);
    this.queue = s.queue.map((id) => this.map.sites.find((x) => x.id === id)!);
    this.works = new Map(s.works);
    const fill = (net: Net, from: SavedNet, site: (id: string) => Site | undefined): void => {
      net.nodes = new Map(from.nodes.map((x) => [x.id, { ...x, has: { ...x.has }, coming: { air: 0, sugar: 0 }, site: site(x.id) }]));
      net.lines = new Map(from.lines.map((l) => [l.id, { ...l }]));
      net.n = from.n;
    };
    fill(this.body, s.body, (id) => this.map.sites.find((x) => x.id === id));
    for (const [id, level] of s.grown) {
      const net = this.grow(id, level);
      const sites = insideOf(id, this.body.nodes.get(id)!.site, level).sites;
      fill(net, s.inside.find((x) => x.id === id)!, (p) => sites.find((x) => x.id === p));
    }
    this.remember();
  }
}
interface SavedNet { id: string; n: number; nodes: Node[]; lines: Line[] }
export interface Saved {
  v: 1; day: number; lives: number; score: number; energy: number; stock: number; items: Round['items']; wides: number; bought: Round['bought']; charge: number; t: number;
  sugarOn: boolean; lessons: boolean; plan: number[]; queue: string[]; grown: [string, number][]; works: [string, number][]; body: SavedNet; inside: SavedNet[];
}
export { JOBS };
