import { Network, type NetData } from './network';
import { DEEPEST, depthOf, partOf, PART_IDS, place, zone } from './places';

const LEGS = ['legL', 'legR'];
const ARMS = ['armL', 'armR'];
const all = (ids: string[], k: number): Record<string, number> => Object.fromEntries(ids.map((id) => [id, k]));

/** The way into the game: one part after another wakes up. */
export interface Lesson {
  parts: string[];
  free?: string;
  stock: number;
  /** Say the next step out loud. Later lessons only name the goal and help when asked. */
  guide: boolean;
  goal: [string, string];
  done: [string, string];
  next: string;
}
export const LESSONS: Lesson[] = [
  { parts: ['legR'], free: 'legR', stock: 165, guide: true, goal: ['The right leg', ''], done: ['The leg works', 'Lines, junctions and thickness: that is the whole trick. But this blood came from nowhere.'], next: 'Zoom out' },
  { parts: ['legR'], stock: 290, guide: true, goal: ['The heart', ''], done: ['The heart feeds the leg', 'Next, the head needs blood too.'], next: 'Wake the head' },
  { parts: ['legR', 'head'], stock: 390, guide: true, goal: ['The head', ''], done: ['Leg and head are fed', 'The second leg is yours to work out.'], next: 'Wake the left leg' },
  { parts: ['legR', 'head', 'legL'], stock: 640, guide: false, goal: ['New: the left leg', 'Build a network in the leg and connect it to the heart. Two parts can share one thick line.'], done: ['Both legs are fed', 'Now the rest of the body wakes up.'], next: 'Wake belly and arms' },
  { parts: PART_IDS, stock: 1020, guide: false, goal: ['New: the belly and both arms', 'Feed all six parts. Sharing lines saves vessel.'], done: ['The whole body runs', 'Now it has to get through the week.'], next: 'Start Monday' },
];

export interface Day {
  name: string;
  what: string;
  text: string;
  work: Record<string, number>;
}
export const WEEK: Day[] = [
  { name: 'Monday', what: 'A long walk', text: 'The legs need half as much again.', work: all(LEGS, 1.5) },
  { name: 'Tuesday', what: 'A big lunch', text: 'The belly needs double. The legs rest.', work: { belly: 2 } },
  { name: 'Wednesday', what: 'A run', text: 'The legs need double, the arms half as much again, and the belly can wait.', work: { ...all(LEGS, 2), ...all(ARMS, 1.5), belly: 0.5 } },
  { name: 'Thursday', what: 'An exam', text: 'The head needs two and a half times as much.', work: { head: 2.5 } },
  { name: 'Friday', what: 'Swimming', text: 'The arms need double and the legs half as much again.', work: { ...all(ARMS, 2), ...all(LEGS, 1.5) } },
  { name: 'Saturday', what: 'A dinner party', text: 'The belly needs double and the head half as much again.', work: { belly: 2, head: 1.5 } },
  { name: 'Sunday', what: 'A day of rest', text: 'Nobody needs anything extra. A good day to rebuild.', work: {} },
];
export const dayAt = (n: number): Day => WEEK[(n - 1) % 7]!;

export interface WorldSave {
  /** Below LESSONS.length: the lesson. From there on, days are counted. */
  lesson: number;
  day: number;
  energy: number;
  heart: number;
  stock: number;
  max: number;
  /** How often each thing was bought, which sets its price. */
  bought: { stock: number; heart: number };
  opened: string[];
  net: NetData;
  focus: string;
  /** Between two days: the day is over and tomorrow has not begun. */
  evening: boolean;
}
/** Vessel on the first Monday. */
const FIRST_STOCK = 1250;
export const MAX_SIZE = 12;
export interface Offer {
  id: 'stock' | 'heart' | 'max';
  name: string;
  text: string;
  price: number;
}

/** The game around the network: what each day asks, what it pays, and what you can grow with it. */
export class World {
  net = new Network();
  lesson = 0;
  day = 0;
  energy = 0;
  heart = 45;
  stock = LESSONS[0]!.stock;
  max = 5;
  bought = { stock: 0, heart: 0 };
  focus = 'legR';
  evening = false;

  constructor(save?: WorldSave | null) {
    if (save) {
      const { net, opened, ...rest } = save;
      Object.assign(this, structuredClone(rest));
      this.net.opened = new Set(opened);
      this.setup();
      this.net.load(net);
    } else this.setup();
  }
  save(): WorldSave {
    const { lesson, day, energy, heart, stock, max, bought, focus, evening } = this;
    return structuredClone({ lesson, day, energy, heart, stock, max, bought, focus, evening, opened: [...this.net.opened], net: this.net.data() });
  }
  get teaching(): Lesson | null {
    return LESSONS[this.lesson] ?? null;
  }
  get today(): Day | null {
    return this.day ? dayAt(this.day) : null;
  }
  get left(): number {
    return this.stock - this.net.used;
  }
  get fed(): boolean {
    return this.net.lines.length > 0 && this.net.short.size === 0;
  }
  private setup(): void {
    const l = this.teaching;
    this.net.parts = l ? l.parts : PART_IDS;
    this.net.free = l?.free ?? null;
    this.net.heart = l ? Infinity : this.heart;
    this.net.work = this.today?.work ?? {};
    if (l) this.stock = l.stock;
    this.net.solve();
  }
  /** From one lesson to the next, and from the last one into Monday. */
  advance(): void {
    this.lesson++;
    if (!this.teaching) this.begin();
    this.focus = this.teaching?.free ?? 'body';
    this.setup();
  }
  private begin(): void {
    this.day = 1;
    this.stock = FIRST_STOCK;
  }
  /** Start at a later lesson, or at the first day, with finished networks. */
  jump(lesson: number): void {
    const fresh = new World();
    Object.assign(this, fresh);
    this.lesson = lesson;
    if (lesson > 0) {
      this.net.parts = LESSONS[lesson - 1]!.parts;
      this.net.free = lesson === 1 ? 'legR' : null;
      for (const p of this.net.parts) this.net.example(p);
      if (lesson > 1) this.net.example('body');
      this.net.fit();
      this.stock = LESSONS[lesson - 1]!.stock;
    }
    if (!this.teaching) this.begin();
    this.focus = this.teaching?.free ?? 'body';
    this.setup();
  }

  /** What this day pays if it ended now. Feeding everyone pays half as much again. */
  get pay(): number {
    let got = 0;
    for (const g of this.net.got.values()) got += g;
    return Math.max(1, Math.ceil((got / 4) * (this.fed ? 1.5 : 1)));
  }
  endDay(): number {
    const pay = this.pay;
    this.energy += pay;
    this.evening = true;
    return pay;
  }
  startDay(): void {
    this.evening = false;
    this.day++;
    this.focus = 'body';
    this.setup();
  }
  /** What tomorrow asks from the heart. */
  get tomorrow(): { day: Day; need: number } {
    const day = dayAt(this.day + 1);
    return { day, need: this.net.leaves().reduce((s, p) => s + this.net.need(p, day.work), 0) };
  }

  offers(): Offer[] {
    const more = Math.max(150, Math.round((this.stock * 0.14) / 10) * 10);
    const beat = Math.max(8, Math.round(this.heart * 0.16));
    const out: Offer[] = [
      { id: 'stock', name: 'More vessel', text: `${more} extra to build with`, price: 5 + 2 * this.bought.stock },
      { id: 'heart', name: 'Stronger heart', text: `Pumps ${this.heart + beat} instead of ${this.heart}`, price: 5 + 2 * this.bought.heart },
    ];
    if (this.max < MAX_SIZE) out.push({ id: 'max', name: 'Thicker lines', text: 'One size more for every line', price: 12 + 8 * (this.max - 5) });
    return out;
  }
  buy(id: Offer['id']): boolean {
    const o = this.offers().find((q) => q.id === id);
    if (!o || o.price > this.energy) return false;
    this.energy -= o.price;
    if (id === 'stock') {
      this.stock += Math.max(150, Math.round((this.stock * 0.14) / 10) * 10);
      this.bought.stock++;
    } else if (id === 'heart') {
      this.heart += Math.max(8, Math.round(this.heart * 0.16));
      this.bought.heart++;
    } else this.max++;
    this.net.heart = this.heart;
    this.net.solve();
    return true;
  }

  // ---------------------------------------------------------------- going deeper

  canOpen(id: string): boolean {
    return this.day > 0 && depthOf(id) >= 2 && depthOf(id) < DEEPEST && !this.net.opened.has(id);
  }
  priceOf(id: string): number {
    return 4 + 2 * (depthOf(id) - 2) + Math.floor(this.net.opened.size / 3);
  }
  /** Vessel that comes with an opened organ: enough for its inside with a bit to spare. */
  giftOf(id: string): number {
    return zone(id).places.length * 20;
  }
  /** How much more blood it will need, at rest. */
  growthOf(id: string): number {
    return zone(id).places.length - place(id).need;
  }
  openUp(id: string): boolean {
    if (!this.canOpen(id) || this.priceOf(id) > this.energy) return false;
    this.energy -= this.priceOf(id);
    this.stock += this.giftOf(id);
    this.net.opened.add(id);
    this.net.solve();
    return true;
  }
  get deepest(): number {
    return Math.max(1, ...[...this.net.opened].map(depthOf));
  }
  partName(id: string): string {
    return zone(partOf(id)).name;
  }
}
