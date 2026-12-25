import '../ui/style.css';
import './round.css';
import { Sound } from '../audio/sound';
import { dist, nearest, pathLength, simplify, type Pt } from '../sim/geom';
import { button, clear, h, icon, noFling, svg, type IconName } from '../ui/dom';
import { HUMAN } from './bodies';
import { apart } from './route';
import { jobOf, JOBS } from './inside';
import { DRY, type Cargo, type Line, type Net, type Node } from './net';
import { DAY, LIVES, Round, type Offer, type Saved } from './sim';
import { RoundView } from './view';

const pic = (body: string): SVGElement => svg(`<svg viewBox="0 0 120 52">${body}</svg>`, 'pic');
const path = (d: string, w: number): string => `<path d="${d}" stroke="#a8323a" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const dots = (n: number, x: number, y: number, c: string, square = false): string => Array.from({ length: n }, (_, i) => square
  ? `<rect x="${x + i * 14 - 4.5}" y="${y - 4.5}" width="9" height="9" rx="2" fill="${c}"/>` : `<circle cx="${x + i * 14}" cy="${y}" r="5" fill="${c}"/>`).join('');
const RED = '#ff7a5e';
const heart = (x: number): string => `<circle cx="${x}" cy="26" r="14" fill="#3a1a22" stroke="#05070d" stroke-width="3"/><path d="M${x} 35c-14-9-12-18-5-18 3 0 5 3 5 4 0-1 2-4 5-4 7 0 9 9-5 18z" fill="${RED}"/>`;
const arrow = '<path d="M56 26h9M61.5 22l4 4-4 4" stroke="#98a3bb" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
/** Everything you can spend energy on shows what it does. */
const OFFERS: Record<Offer, { name: string; text: string; pic: () => SVGElement }> = {
  wide: { name: 'Wide vessel', text: 'Twice as many cells fit through one vessel. You tap which.', pic: () => pic(path('M8 26H46', 9) + dots(2, 18, 26, '#ffc0b0') + arrow + path('M80 26H108', 24) + dots(3, 80, 20, '#ffc0b0') + dots(3, 80, 32, '#ffc0b0')) },
  air: { name: '2 air cells', text: 'The heart fills more organs at the same time.', pic: () => pic(heart(24) + dots(2, 62, 26, RED)) },
  sugar: { name: '2 sugar cells', text: 'The stomach fills more organs at the same time.', pic: () => pic('<circle cx="24" cy="26" r="14" fill="#5a4a1e" stroke="#ffd66b" stroke-width="3"/>' + dots(2, 62, 26, '#ffd66b', true)) },
  vessel: { name: '50 cm of vessel', text: 'More length to draw with, right now.', pic: () => pic(path('M10 40C34 0 56 60 78 22S104 14 110 14', 9)) },
  heart: { name: 'A second heart', text: 'You tap a vessel, and a heart with 6 air cells grows there. Best far from the first.', pic: () => pic(path('M8 26H112', 9) + heart(84)) },
};
/** The marks on the screen. Each has one meaning. */
const mark = (body: string): SVGElement => svg(`<svg viewBox="0 0 40 40">${body}</svg>`, 'mark');
const tank = (air: number, sugar: number | null, rim = '#efe6d8'): string => {
  const h = (f: number): number => 33 - 26 * f;
  const id = `t${Math.round(air * 100)}${sugar === null ? 'n' : Math.round(sugar * 100)}`;
  return `<clipPath id="${id}"><circle cx="20" cy="20" r="13"/></clipPath><circle cx="20" cy="20" r="14.5" fill="#141a2b"/><g clip-path="url(#${id})"><rect x="6" y="${h(air)}" width="${sugar === null ? 28 : 14}" height="30" fill="#ff674a"/>${sugar === null ? '' : `<rect x="20" y="${h(sugar)}" width="14" height="30" fill="#ffcc5c"/><path d="M20 6v28" stroke="#0a0d17" stroke-width="2"/>`}</g><circle cx="20" cy="20" r="14.5" fill="none" stroke="${rim}" stroke-width="2.5"/>`;
};
const BOLT = '<path d="M23 4L9 23h9l-2 13 15-19h-9z" fill="#ffcc5c"/>';
const MARKS = {
  tank: () => mark(tank(0.65, null)),
  low: () => mark(tank(0.2, null, '#ffb547')),
  sugar: () => mark(tank(0.75, 0.4)),
  dry: () => mark(tank(0, null, '#ff5468') + '<path d="M20 1.5a18.5 18.5 0 0118.5 18.5A18.5 18.5 0 0120 38.5" fill="none" stroke="#ff5468" stroke-width="3"/>'),
  line: () => mark('<path d="M2 20h36" stroke="#e8923f" stroke-width="11"/><circle cx="20" cy="20" r="8" fill="#7a3440" stroke="#05070d" stroke-width="3"/><circle cx="20" cy="20" r="16" fill="none" stroke="#ffb547" stroke-width="2"/>'),
  cells: () => mark('<path d="M2 20h36" stroke="#8e2a31" stroke-width="18"/><circle cx="12" cy="15.5" r="4" fill="#ff9a84"/><circle cx="28" cy="24.5" r="3" fill="#8c6bd1"/>'),
  clot: () => mark('<path d="M2 20h36" stroke="#8e2a31" stroke-width="12"/><circle cx="20" cy="20" r="9" fill="#6b0f24" stroke="#05070d" stroke-width="3"/><circle cx="20" cy="20" r="16" fill="none" stroke="#ff5468" stroke-width="2"/>'),
  race: () => icon('nerve', 'mark'),
  inside: () => mark('<circle cx="20" cy="22" r="14" fill="#3a1a22" stroke="#efe6d8" stroke-width="2.5"/><path d="M20 10v9M20 19l-7 8M20 19l7 8" stroke="#c2444a" stroke-width="4" fill="none"/><circle cx="13" cy="27" r="3.5" fill="#ff674a"/><circle cx="27" cy="27" r="3.5" fill="#ff674a"/><circle cx="12" cy="4.5" r="2.5" fill="#efe6d8"/><circle cx="20" cy="3" r="2.5" fill="#efe6d8"/><circle cx="28" cy="4.5" r="2.5" fill="#ff5468"/>'),
  energy: () => mark(BOLT),
};
/** What each day of the first round adds. */
const NEWS: Record<number, { name: string; text: string; mark: keyof typeof MARKS }> = {
  2: { name: 'New: sugar and energy', text: 'Some organs get a yellow half that needs sugar from the stomach. And you earned energy: spend it under Grow.', mark: 'sugar' },
  3: { name: 'New: look inside', text: 'Organs have a network of their own. Your heart opens for free today. Feed its parts and it makes more air cells.', mark: 'inside' },
  4: { name: 'New: waiting in line', text: 'Cells pass every organ and junction one by one. Orange means that they wait in line. Draw a second route, or make the vessel wide.', mark: 'line' },
  5: { name: 'New: the racing heart', text: 'Deliveries charge the race button. When it lights up, tap it, and everything goes faster for 8 seconds.', mark: 'race' },
  6: { name: 'New: clots', text: 'Where blood stands still too long, a clot can close the vessel for a while. Racing the heart flushes it away.', mark: 'clot' },
};
const nameOf = (n: Node): string => (n.site?.name.toLowerCase() ?? (n.kind === 'join' ? 'junction' : n.cargo === 'air' ? 'heart' : 'stomach'));
const cap = (t: string): string => t[0]!.toUpperCase() + t.slice(1);
const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const NOTES = [196, 220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
const read = (k: string): number => { try { return Number(localStorage.getItem('omloop-round-' + k)) || 0; } catch { return 0; } };
const write = (k: string, v: number): void => { try { localStorage.setItem('omloop-round-' + k, String(v)); } catch { /* the preview may not keep anything */ } };

let kept: string | null = null;
const loadGame = (): Saved | null => {
  let raw = kept;
  try { raw = localStorage.getItem('omloop-round-game') ?? raw; } catch { /* only kept while the page is open */ }
  try {
    const s = JSON.parse(raw ?? 'null') as Saved | null;
    return s?.v === 1 ? s : null;
  } catch { return null; }
};
const keepGame = (s: Saved | null): void => {
  kept = s && JSON.stringify(s);
  try { if (kept) localStorage.setItem('omloop-round-game', kept); else localStorage.removeItem('omloop-round-game'); } catch { /* idem */ }
};

class Game {
  readonly view = new RoundView();
  private readonly sound = new Sound();
  private readonly ui = document.getElementById('ui')!;
  private readonly stage = document.getElementById('stage')!;
  round: Round | null = null;
  /** What a tap on an organ or the heart opened, so the card can follow what happens. */
  private asked: Node | null = null;
  private paused = false;
  private speed = 1;
  private hud: Record<string, HTMLElement> = {};
  private tags = new Map<string, { el: HTMLElement; until: number }>();
  private toastUntil = 0;
  private pen: { from: Node | { line: Line; at: Pt }; pts: Pt[]; moved: boolean; x: number; y: number } | null = null;
  private readonly fingers = new Map<number, Pt>();
  private end = 0;
  private lastNote = 0;
  private told = new Set<string>();
  /** Start was tapped once while something still had no vessel. */
  private warned = false;

  async start(): Promise<void> {
    await Promise.all([this.view.init(this.stage), document.fonts.load('700 20px Anybody'), document.fonts.load('500 16px Mona')]);
    this.view.onDive = (id) => this.dive(id);
    this.view.onFrame = (dt) => this.tick(dt);
    this.view.onBeat = () => { if (this.round?.phase === 'day' && !this.round.over && !this.stopped) this.sound.beat(70, 90, this.round.racing ? 0.8 : 0.15); };
    addEventListener('pointerdown', () => this.sound.wake(), { capture: true });
    noFling(this.stage);
    this.stage.addEventListener('pointerdown', (e) => this.down(e));
    this.stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.round && !this.round.over && !this.pen) this.view.pinch(0, 0, Math.exp(-Math.max(-80, Math.min(80, e.deltaY)) * 0.003), e.clientX, e.clientY);
    }, { passive: false });
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', (e) => { this.fingers.delete(e.pointerId); this.drop(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden || !this.round || this.round.over) return; if (this.round.phase === 'day') this.pause(true); else keepGame(this.round.save()); });
    addEventListener('keydown', (e) => { if (e.key === ' ' && this.round) { e.preventDefault(); if (this.round.phase === 'day') this.pause(!this.paused); } });
    this.home();
    document.getElementById('boot')?.remove();
  }
  private get reading(): boolean { return !!this.hud.sheet?.classList.contains('on'); }
  private get stopped(): boolean { return this.paused || this.reading || !!this.view.aim; }
  private get net(): Net { return this.view.net!; }

  // ---------------------------------------------------------------- screens

  home(): void {
    if (this.round?.phase === 'plan' && !this.round.over) keepGame(this.round.save());
    this.round = null;
    this.asked = null;
    const saved = loadGame();
    this.view.inset = { top: 165, bottom: 210 };
    this.view.show(HUMAN, null);
    const best = read('days');
    const learned = this.learned;
    clear(this.ui, h('div.title', h('div.logo', 'Omloop'), h('p', 'Plan the vessels of a whole body, and inside its organs. Then watch the day put your plan to the test.')), h('div.grow', { style: 'pointer-events:none' }), h('div.picks',
      best ? h('p.best', `Best so far: day ${best}`) : null,
      saved ? button(`Continue on day ${saved.day}`, () => this.play(saved.lessons, saved), { cls: 'solid', id: 'go-on' }) : null,
      button(learned || saved ? 'New body' : 'Play, one new thing each day', () => this.play(!learned), { cls: saved ? 'soft' : 'solid', id: 'play' }),
      h('div.row', button(learned ? 'Play with lessons' : 'Skip the lessons', () => this.play(learned), { cls: 'soft grow', id: 'other' }), button('How it works', () => this.explain(), { cls: 'soft grow', id: 'how' }))), h('div.veil', { id: 'help' }));
  }
  /** The lessons are over once you have seen the day that brings the last new thing. */
  private known = false;
  private get learned(): boolean { return this.known || read('learned-long') > 0; }
  private explain(): void {
    const box = this.ui.querySelector('#help')!;
    const row = (m: keyof typeof MARKS, text: string): HTMLElement => h('div.sign', MARKS[m](), h('span', text));
    clear(box, h('div.box.rules', h('h2', 'How it works'),
      row('tank', 'An organ is a tank. Red is air from the heart. It runs empty by itself, and every red cell fills it a bit.'),
      row('sugar', 'A yellow half is sugar, from the stomach.'),
      row('dry', `Empty? Then you have ${DRY} seconds. After that the organ faints. The body survives that ${LIVES - 1} times.`),
      row('cells', 'Bright cells are full. Purple cells are empty and go back for more.'),
      row('inside', 'An opened organ has a small network inside. Each dot above it is a part, and a red dot is a part without blood.'),
      row('energy', 'Every evening you earn energy. Spend it on cells, vessels, or opening organs.'),
      row('line', 'Orange means that cells wait in line. They pass organs and junctions one by one.'),
      h('p', 'Tap an organ to see how much it uses and what slows it down. Tap a vessel to remove it, and you get its length back.'),
      button('Got it', () => { box.className = 'veil'; }, { cls: 'solid', id: 'gotit' })));
    box.className = 'veil on';
  }
  play(lessons: boolean, saved?: Saved): void {
    this.round = new Round(HUMAN, Math.random, lessons, saved);
    this.view.inset = { top: 144, bottom: 104 };
    this.view.show(HUMAN, this.round);
    this.view.aim = null;
    this.paused = false;
    this.speed = 1;
    this.end = 0;
    this.asked = null;
    this.tags.clear();
    this.told.clear();
    this.warned = false;
    const H = (this.hud = {
      day: h('b.num'), what: h('span'), lives: h('div.lives'), home: button(null, () => (this.view.focus === 'body' ? this.home() : this.dive('body')), { icon: 'back', cls: 'round', title: 'Back' }),
      body: h('button.bodychip', { id: 'to-body', onclick: () => this.dive('body') }), track: h('i'), toast: h('div.toast2'), tags: h('div.tags'), stock: h('b.num'), stockbox: h('div.stock'), items: h('div.items'), card: h('div.linecard'), sheet: h('div.veil'),
      pause: button(null, () => this.pause(!this.paused), { icon: 'pause', cls: 'round soft', title: 'Pause' }),
      fast: button('1x', () => { this.speed = this.speed === 1 ? 2 : 1; this.hud.fast!.textContent = this.speed + 'x'; }, { cls: 'soft fast', title: 'Speed' }),
      grow: h('button.chip.grow2', { id: 'grow', onclick: () => this.shop() }),
      go: button('Start the day', () => this.startDay(), { cls: 'solid go', id: 'go' }),
      race: h('button.race', { 'aria-label': 'Let the heart race', onclick: () => this.race() }, icon('nerve'), h('span', 'Race')),
    });
    H.stockbox!.append(h('span', 'Vessel'), H.stock!);
    clear(this.ui,
      h('div.top', H.home!, h('button.when', { id: 'when', onclick: () => this.days() }, H.day, H.what, h('div.track2', H.track)), H.lives, H.fast, H.pause),
      H.toast, h('div.grow', { style: 'pointer-events:none' }), H.tags, H.body!, H.card, h('div.tray', H.stockbox, H.grow!, H.items, H.go!, H.race), H.sheet, h('div.veil', { id: 'help' }));
    this.drawItems();
    if (saved) {
      this.told.add('free').add('linked');
      if (this.round.sugarOn) this.told.add('sugar');
      if (this.round.inside.size) this.told.add('in');
      this.say(`Day ${saved.day}. Time stands still while you plan.`, 4);
    }
  }
  private pause(on: boolean): void {
    if (!this.round || this.round.over) return;
    this.paused = on;
    clear(this.hud.pause!, icon(on ? 'play' : 'pause'));
    this.hud.pause!.classList.toggle('soft', !on);
    this.hud.pause!.classList.toggle('solid', on);
    this.close();
    if (on) {
      this.say('Paused. You can keep building.', 1e9);
      clear(this.hud.card!, button('How it works', () => this.explain(), { cls: 'soft', icon: 'book' }));
      this.hud.card!.classList.add('on');
    } else this.say('', 0);
  }
  private say(text: string, seconds: number, cls = ''): void {
    const t = this.hud.toast!;
    t.textContent = text;
    t.className = 'toast2 ' + cls + (text ? ' on' : '');
    this.toastUntil = this.view.time + seconds;
  }
  private tag(n: Node, text: string, seconds: number, cls = ''): void {
    let t = this.tags.get(n.id);
    if (!t) {
      t = { el: h('div.name'), until: 0 };
      this.hud.tags!.append(t.el);
      this.tags.set(n.id, t);
    }
    t.el.textContent = text;
    t.el.className = 'name ' + cls;
    t.until = this.view.time + seconds;
  }

  // ---------------------------------------------------------------- every frame

  private tick(dt: number): void {
    const r = this.round;
    if (!r) return;
    if (r.over) return this.ending(dt);
    if (!this.stopped) {
      // while you draw, time slows down
      const rate = this.pen?.moved ? 0.3 : this.speed;
      for (let left = dt * rate; left > 0; left -= 1 / 40) r.step(Math.min(left, 1 / 40));
    }
    this.listen(r);
    this.teach(r);
    const H = this.hud;
    const plan = r.phase === 'plan';
    const inner = this.view.focus !== 'body';
    const at = inner ? r.body.nodes.get(this.view.focus)! : null;
    H.day!.textContent = at ? cap(nameOf(at)) : `Day ${r.day}`;
    H.what!.textContent = at ? (plan ? `Day ${r.day}, planning` : `Day ${r.day}, ${r.happening.name.toLowerCase()}`) : plan ? `Planning: ${r.happening.name.toLowerCase()}` : r.happening.name;
    H.track!.style.width = plan ? '0%' : `${(r.clock / DAY) * 100}%`;
    H.track!.className = r.clock > 5 && r.happening.groups.length ? 'busy' : '';
    const lives = '♥'.repeat(r.lives) + '♡'.repeat(LIVES - r.lives);
    if (H.lives!.textContent !== lives) {
      H.lives!.textContent = lives;
      H.lives!.setAttribute('aria-label', count(r.lives, 'life').replace('lifes', 'lives'));
    }
    H.go!.style.display = plan ? '' : 'none';
    H.fast!.style.display = H.pause!.style.display = plan ? 'none' : '';
    H.grow!.style.display = plan && r.has('grow') ? '' : 'none';
    const e = `${r.energy}`;
    if (H.grow!.dataset.e !== e) {
      H.grow!.dataset.e = e;
      clear(H.grow!, h('b.num', svg(`<svg viewBox="6 2 28 36">${BOLT}</svg>`, 'bolt'), e), h('span', 'Grow'));
    }
    // the picture makes room for what lies over it, but never while you draw
    const words = this.toastUntil > this.view.time ? 14 + H.toast!.offsetHeight : 0;
    if (!this.pen) this.view.inset = { top: 86 + (plan ? words : 44), bottom: 100 + (inner ? 52 : 0) + (this.asked ? H.card!.offsetHeight : 0) };
    // inside an organ you still see how the body is doing
    H.body!.style.display = inner ? '' : 'none';
    if (inner) {
      const bad = r.body.organs.filter((n) => n.alarm > 0);
      const low = r.body.organs.filter((n) => n.alarm <= 0 && r.body.level(n, r.body.short(n)) < 0.3);
      H.body!.className = 'bodychip' + (bad.length ? ' bad' : low.length ? ' low' : '');
      H.body!.textContent = bad.length ? `${cap(nameOf(bad[0]!))} is empty! Back to the body` : low.length ? `Body: ${count(low.length, 'organ')} running low` : 'Body: all fine';
    }
    const cost = this.pen?.moved && this.view.stroke ? this.cost() : 0;
    H.stock!.textContent = cost ? `${Math.ceil(cost)} of ${Math.floor(r.stock)} cm` : `${Math.floor(r.stock)} cm`;
    H.race!.style.display = !plan && r.has('race') ? '' : 'none';
    this.follow(r);
    H.stockbox!.classList.toggle('no', r.stock - cost < 0);
    H.race!.style.setProperty('--f', `${(r.racing > 0 ? r.racing / 8 : r.charge) * 100}%`);
    H.race!.classList.toggle('ready', r.charge >= 1);
    H.race!.classList.toggle('on', r.racing > 0);
    if (this.toastUntil < this.view.time) H.toast!.classList.remove('on');
    const net = this.net;
    if (inner) for (const n of net.organs) this.tag(n, n.site!.name, 0.3, n.has[net.short(n)] <= 0 ? 'none' : '');
    else for (const n of net.organs) {
      if (n.alarm > 0) {
        this.tag(n, String(Math.ceil((1 - n.alarm) * DRY)), 0.3, 'count');
        continue;
      }
      const k = r.factor(n.site!);
      const t = this.tags.get(n.id);
      if (k > 1 && (!t || t.el.classList.contains('uses'))) this.tag(n, `×${k}`, 0.3, 'uses');
    }
    // how many cells are ready to go
    for (const n of net.nodes.values()) if (n.kind === 'source' && !(this.tags.get(n.id)?.el.className === 'name '))
      this.tag(n, net.host ? (net.supply(n.cargo!) ? `${n.cargo === 'air' ? 'Air' : 'Sugar'} comes in` : `The ${nameOf(net.host)} is low`) : plan ? count(n.fleet, `${n.cargo} cell`) : `${n.home} ready`, 0.3, net.host ? (net.supply(n.cargo!) ? 'ready' : 'none') : n.home ? 'ready' : 'none');
    for (const [id, t] of this.tags) {
      const n = net.nodes.get(id);
      if (!n || t.until < this.view.time) {
        t.el.remove();
        this.tags.delete(id);
        continue;
      }
      const [x, y] = this.view.toScreen(n.p);
      const w = t.el.offsetWidth / 2 + 6;
      // the countdown stands in the empty tank, names and numbers stand below
      const inside = t.el.classList.contains('count');
      t.el.style.transform = `translate(${Math.min(this.view.w - w, Math.max(w, x))}px, ${y + (inside ? 0 : (n.kind === 'source' ? 22 : 17) * this.view.mark)}px) translate(-50%, ${inside ? -50 : 0}%)`;
    }
  }
  private listen(r: Round): void {
    for (const e of r.events.splice(0)) {
      if (e.t === 'fed') {
        if (this.view.time - this.lastNote > 0.07) {
          this.lastNote = this.view.time;
          if (e.net !== this.net) continue;
          const i = e.net.organs.indexOf(e.node);
          this.sound.note(NOTES[i % NOTES.length]! * (e.cargo === 'sugar' ? 2 : 1), 0.04);
        }
      } else if (e.t === 'wake') {
        this.view.free = false;
        this.sound.phase();
        if (this.net === r.body) this.tag(e.node, e.node.site?.name ?? 'Stomach', 1e9);
        if (e.linked && e.node.id === 'stomach') {
          this.told.add('sugar');
          this.say('The stomach woke up on your vessel, so it is connected already.', 9);
        }
      } else if (e.t === 'event') {
        this.say(`${r.happening.name}. ${r.happening.text}`, 6, 'big');
        this.sound.go();
      } else if (e.t === 'evening') this.evening();
      else if (e.t === 'faint') {
        this.sound.fail();
        if (r.lives) this.say(`The ${nameOf(e.node)} fainted. ${r.lives === 1 ? 'One more and the body gives up.' : `${r.lives} lives left.`}`, 5, 'bad');
      } else if (e.t === 'warn') {
        if (e.net !== r.body) {
          if (!this.told.has('dry')) this.say(`A part inside the ${nameOf(r.body.nodes.get(e.net.id)!)} is empty. It stops helping until it gets blood.`, 6);
          this.told.add('dry');
          continue;
        }
        this.sound.fail();
        this.say(`The ${nameOf(e.node)} is empty! Tap it to see why.`, 4, 'bad');
      }
      else if (e.t === 'clot') {
        this.say(this.told.has('clot') ? 'A clot! Race the heart to flush it.' : 'Blood stood still too long and clots. That vessel closes for a while, unless you race the heart to flush it.', this.told.has('clot') ? 3 : 8, 'bad');
        this.told.add('clot');
        this.sound.nerve();
      } else if (e.t === 'rush') this.sound.go();
    }
  }
  /** The first steps of the first morning, and the stomach on the day it wakes up. */
  private teach(r: Round): void {
    this.view.hint = null;
    const o = r.body.organs;
    const body = this.net === r.body;
    if (this.reading) return;
    const once = (k: string, text: string, s: number): void => {
      if (this.told.has(k)) return;
      this.told.add(k);
      this.say(text, s);
    };
    const heart = r.body.nodes.get('heart0')!.p;
    const st = r.body.nodes.get('stomach');
    const linked = (n: Node): boolean => r.body.linesOf(n.id).length > 0;
    this.hud.go!.classList.toggle('calm', r.phase === 'plan' && !o.every(linked));
    if (r.phase === 'day') {
      if (r.day === 1 && r.lessons) {
        if (r.clock < 14) once('go', 'Every red cell fills an organ a bit, and goes back to the heart for more.', 9);
        else if (r.clock < 30) once('free', `Is an organ empty? Then you have ${DRY} seconds to save it. You can build during the day too.`, 9);
      }
    } else if (body) {
      if (!linked(o[0]!)) {
        once('first', 'Time stands still while you plan. The thigh needs blood. Draw a line from the heart to it.', 1e9);
        this.view.hint = { from: heart, to: o[0]!.p };
      } else if (r.day === 1 && !linked(o[1]!)) {
        once('second', 'The brain needs blood too. You can start a line from the heart, an organ, or any vessel.', 1e9);
        this.view.hint = { from: heart, to: o[1]!.p };
      } else if (r.day === 1) once('ready', 'Your plan is ready. Start the day and see if it holds.', 1e9);
      else if (st && !linked(st)) {
        once('sugar', 'The stomach fills the yellow halves with sugar. Connect it to your network.', 1e9);
        if (!r.body.reaches(st, 'air')) this.view.hint = { from: st.p, to: heart };
      } else if (r.lessons && r.has('inside') && !r.inside.size) {
        once('open', 'Tap the heart to open it. It is free today.', 1e9);
        this.view.hint = { from: [heart[0] + 14, heart[1] + 14], to: heart };
      } else if (r.day === 2) once('plan2', 'Connect who woke up, spend your energy under Grow, and start the day when you are happy with it.', 9);
    } else if (this.net.lines.size === 0 && !this.told.has('in')) {
      once('in', this.net.host ? 'Blood enters at the edge and comes out of this organ’s own tank. Draw lines from there to the parts.' : 'Here you are inside. Draw lines from the way in to the parts. Vessels are short here, so they cost little.', 1e9);
    } else if (this.net.lines.size && this.told.has('in') && !this.told.has('in2')) {
      this.told.add('in2');
      this.say(JOBS[jobOf(this.net.id)].per, 6);
    }
  }

  // ---------------------------------------------------------------- asking an organ

  private ask(n: Node): void {
    this.close();
    this.asked = n;
    this.hud.card!.classList.add('on', 'info');
    this.follow(this.round!);
  }
  private inlet(n: Node): boolean { return n.kind === 'source' && !!this.net.host; }
  /** Keeps the card true while cells move. */
  private follow(r: Round): void {
    const n = this.asked;
    if (!n) return;
    const net = this.net;
    if (!net.nodes.has(n.id)) return this.close();
    const card = this.hud.card!;
    let text: string;
    let good = false;
    this.view.route = null;
    if (this.inlet(n)) {
      const ok = net.supply(n.cargo!);
      text = ok ? `This is the ${nameOf(net.host!)}’s own ${n.cargo}, ${Math.round(net.level(net.host!, n.cargo!) * 100)}% full. The parts share what the body brings here.` : `The ${nameOf(net.host!)} is low itself, so it stops sharing. Bring it more blood in the body.`;
      good = ok;
    } else if (r.phase === 'plan' && n.kind === 'source') {
      text = `Sends out ${n.fleet} ${n.cargo} cells. Each one fills an organ a bit and then comes back.`;
      good = true;
    } else if (n.kind === 'source') {
      const what = n.cargo === 'air' ? 'air' : 'sugar';
      text = n.home ? `${n.home} of ${n.fleet} ${what} cells are ready. The others are on their way.` : `All ${n.fleet} ${what} cells are on their way. Short routes bring them back sooner.`;
      good = n.home > 0;
    } else {
      const why = net.why(n);
      const main = why === 'air' || why === 'sugar' ? why : net.short(n);
      const { lines, slow } = net.route(n, main);
      this.view.route = { lines: new Set(lines), slow };
      const pct = (c: Cargo): string => `${c} ${Math.round(net.level(n, c) * 10) * 10}%`;
      const both = net.uses(n, 'sugar');
      const use = Math.max(1, Math.round((r.rate(net, n, 'air') + (both ? r.rate(net, n, 'sugar') : 0) + (net === r.body ? r.drawn(n) : 0)) * DAY));
      const coming = n.coming.air + n.coming.sugar;
      const state = `Has ${pct('air')}${both ? ` and ${pct('sugar')}` : ''}. Uses ${count(use, 'cell')} ${r.happening.groups.includes(n.site!.group) ? 'today' : 'a day'}${coming ? `, ${coming} on the way` : ''}. `;
      if (why === 'air') text = state + (net.host ? 'No vessel leads here yet. Draw one from the way in.' : 'No vessel leads here from the heart. Draw one.');
      else if (why === 'sugar') text = state + 'No vessel leads here from the stomach.';
      else if (why === 'host') text = state + `The ${nameOf(net.host!)} itself is low, so it stops sharing. Bring it more blood in the body.`;
      else if (net.level(n, main) > 0.6) [text, good] = [state, true];
      else if (why === 'cells' || why === 'sugarcells') text = state + `All ${main} cells are busy. Make routes shorter, or buy more cells in the morning.`;
      else if (slow) text = state + `Cells wait in line at the ${nameOf(slow)}. Draw a route around it, or use a wide vessel there.`;
      else [text, good] = [state, true];
    }
    const name = nameOf(n);
    const price = net === r.body && r.has('inside') && r.canOpen(n.id) ? r.openPrice(n.id) : null;
    const inner = net === r.body ? r.inside.get(n.id) : undefined;
    const key = name + text + price + r.phase + r.energy + !!inner;
    if (card.dataset.key === key) return;
    card.dataset.key = key;
    const job = JOBS[jobOf(n.id)];
    const grow = price !== null && r.phase === 'plan' ? button(inner ? `Add 2 parts, ${price} energy` : price ? `Open it, ${price} energy` : 'Open it, free', () => {
      const first = !r.inside.has(n.id);
      if (!r.openUp(n.id)) return this.say(`That takes ${price} energy. You have ${r.energy}.`, 4);
      this.sound.phase();
      if (first) this.dive(n.id);
      else this.say(`The ${name} grew 2 more parts.`, 4);
    }, { cls: r.energy >= price ? (inner ? 'soft' : 'solid') : 'soft', id: 'openup' }) : null;
    const look = inner ? button('Look inside', () => this.dive(n.id), { cls: 'solid', id: 'look' }) : null;
    clear(card, h('div.tellme', { class: good ? '' : 'tight' }, h('b', cap(name)), h('span', text),
      price !== null || inner ? h('span.job', job.per) : null, grow || look ? h('div.acts', look, grow) : null), button(null, () => this.close(), { icon: 'close', cls: 'round', title: 'Close' }));
    // the card may be tall, so the picture makes room for it
  }

  // ---------------------------------------------------------------- morning and the end

  private dive(id: string): void {
    this.close();
    this.drop();
    if (this.view.aim) this.aimAt(null);
    this.hud.tags!.replaceChildren();
    this.tags.clear();
    this.toastUntil = 0;
    this.view.dive(id);
    this.sound.tap();
  }
  private shut(): void {
    this.hud.sheet!.className = 'veil';
    clear(this.hud.sheet!);
  }
  private sheet(...body: (HTMLElement | null)[]): void {
    this.drop();
    this.close();
    clear(this.hud.sheet!, h('div.box.rules', ...body));
    this.hud.sheet!.className = 'veil on';
  }
  private startDay(): void {
    const r = this.round!;
    const alone = r.body.organs.filter((n) => !r.body.reaches(n, 'air'));
    if (alone.length && !this.warned) {
      this.warned = true;
      return this.say(`The ${nameOf(alone[0]!)} has no vessel from the heart yet. Tap again to start anyway.`, 5, 'bad');
    }
    this.warned = false;
    keepGame(r.save());
    if (this.view.aim) this.aimAt(null);
    this.close();
    r.start();
    this.told.add('ready');
    this.toastUntil = 0;
    for (const t of this.tags.values()) t.until = Math.min(t.until, this.view.time + 2);
    this.sound.go();
  }
  /** What the days ahead bring, as far as the brain can see. */
  private days(): void {
    const r = this.round!;
    this.sheet(h('h2', `Day ${r.day}: ${r.happening.name.toLowerCase()}`), h('p', r.happening.text), ...this.coming(r), h('p', 'A brain with fed parts inside sees further ahead.'), button('Got it', () => this.shut(), { cls: 'solid', id: 'shut' }));
  }
  private coming(r: Round): HTMLElement[] {
    return r.ahead().map((a) => h('div.ahead', h('b', `Day ${a.day}`), h('span', `${a.what.name}. ${a.what.text}`, a.wakes.length ? h('i', ` Wakes up: ${a.wakes.join(', ').toLowerCase()}.`) : null)));
  }
  /** The day is done: what it earned, and what the next one asks. */
  private evening(): void {
    const r = this.round!;
    const p = r.report!;
    if (this.view.focus !== 'body') this.dive('body');
    this.toastUntil = 0;
    this.view.aim = null;
    this.sound.phase();
    keepGame(r.save());
    if (r.day >= 6) {
      this.known = true;
      write('learned-long', 1);
    }
    const news = r.lessons ? NEWS[r.day] : undefined;
    const awake = r.body.organs.slice(-(r.day % 2 ? 2 : 1)).filter((n) => n.born === r.t);
    this.sheet(h('h2', `Day ${r.day - 1} is done`),
      h('div.sums', ...p.energy.map((e) => h('div', h('span', e.text), h('b.num', `+${e.n}`))), h('div.sum', h('span', 'Energy'), h('b.num', String(r.energy))),
        ...p.jobs.map((j) => h('div', h('span', `${cap(nameOf(r.body.nodes.get(j.organ)!))}: ${j.parts} of ${j.of} parts fed`), h('b.small', j.parts ? JOBS[j.job].short(j.parts) : 'no help'))),
        h('div', h('span', 'New vessel'), h('b.num', `+${p.vessel} cm`))),
      news ? h('div.news', MARKS[news.mark](), h('div', h('b', news.name), h('span', news.text))) : null,
      h('div.ahead', h('b', 'Today'), h('span', `${r.happening.name}. ${r.happening.text}`, awake.length ? h('i', ` Woke up: ${awake.map(nameOf).join(', ')}.`) : null)),
      ...this.coming(r).slice(0, 1),
      button(`Plan day ${r.day}`, () => { this.shut(); this.drawItems(); }, { cls: 'solid', id: 'plan' }));
  }
  /** Spending energy. */
  private shop(): void {
    const r = this.round!;
    const card = (o: Offer): HTMLElement => h('button.prize', { 'data-offer': o, class: r.energy < r.price(o) ? 'poor' : '', onclick: () => {
      if (!r.buy(o)) return;
      this.sound.place();
      this.drawItems();
      if (o === 'wide' || o === 'heart') {
        this.shut();
        if (o === 'heart' && this.view.focus !== 'body') this.dive('body');
        this.aimAt(o);
      } else this.shop();
    } }, OFFERS[o].pic(), h('b', OFFERS[o].name), h('span', OFFERS[o].text), h('em.num', `${r.price(o)} energy`));
    this.sheet(h('h2', `Grow: ${r.energy} energy`), h('div.two', ...(['air', 'sugar', 'wide', 'vessel', 'heart'] as Offer[]).filter((o) => o !== 'heart' || r.day > 3).map(card)),
      r.has('inside') ? h('p', 'Or tap an organ to open it. That pays off every day.') : null, button('Done', () => this.shut(), { cls: 'solid', id: 'shut' }));
  }
  private ending(dt: number): void {
    const r = this.round!;
    const n = r.over!;
    if (!this.end) {
      if (this.view.focus !== 'body') this.dive('body');
      this.hud.body!.style.display = 'none';
      keepGame(null);
      this.drop();
      this.close();
      this.sound.fail();
      this.view.look = n.p;
      this.view.free = false;
      this.hud.tags!.replaceChildren();
      this.say(`The ${n.site!.name.toLowerCase()} fainted.`, 1e9, 'bad');
    }
    const was = this.end;
    this.end += dt;
    if (was < 2.4 && this.end >= 2.4) {
      const why = this.reason(r, n);
      const best = read('days');
      const record = r.day > best;
      if (record) write('days', r.day);
      this.view.look = null;
      this.say('', 0);
      this.ui.querySelector('.tray')?.remove();
      this.ui.querySelector('.top')?.remove();
      this.view.inset = { top: 20, bottom: 330 };
      clear(this.hud.sheet!, h('div.box.end', h('h2', `The ${n.site!.name.toLowerCase()} fainted, and the body gave up on day ${r.day}`), h('p', why), h('div.nums', h('div', h('b.num', r.score), h('span', 'fed')), h('div', h('b.num', r.inside.size), h('span', 'organs opened')), h('div', h('b.num', `${Math.max(best, r.day)}`), h('span', record && best ? 'new best day' : 'best day'))), button('Play again', () => this.play(r.lessons && !this.learned), { cls: 'solid', id: 'again' }), button('Back to the start', () => this.home(), { cls: 'soft' })));
      this.hud.sheet!.className = 'veil on low';
    }
    if (this.end > 2.4) this.view.replay = Math.min(1, ((this.end - 2.4) % 8) / 6);
  }

  private reason(r: Round, n: Node): string {
    const why = r.body.why(n);
    if (why === 'air') return 'No vessel led there from the heart.';
    if (why === 'sugar') return 'Its sugar ran out, and no vessel led there from the stomach.';
    if (why === 'cells' || why === 'sugarcells') return `All your ${why === 'cells' ? 'air' : 'sugar'} cells were on their way. Shorter routes or more cells would have helped.`;
    const slow = r.body.route(n, r.body.short(n)).slow;
    return `Cells waited in line at ${slow ? 'the ' + nameOf(slow) : 'the stops on the way'}. A second route would have helped.`;
  }

  // ---------------------------------------------------------------- tools

  /** Time stands still until you tap a place, or keep it for later. */
  private aimAt(k: 'wide' | 'heart' | null): void {
    this.close();
    this.view.aim = k;
    if (k) this.say(k === 'wide' ? 'Tap the vessel that should be wide.' : 'Tap any vessel, and the heart grows on that spot.', 1e9);
    else this.toastUntil = 0;
    this.drawItems();
    if (!k) return;
    clear(this.hud.card!, button('Keep it for later', () => this.aimAt(null), { cls: 'soft', id: 'later' }));
    this.hud.card!.classList.add('on');
  }

  private drawItems(): void {
    const r = this.round!;
    const chip = (k: 'wide' | 'heart', name: string, ic: IconName): HTMLElement | null =>
      r.items[k] ? h('button.chip', { class: this.view.aim === k ? 'on' : '', 'data-item': k, onclick: () => {
        this.aimAt(this.view.aim === k ? null : k);
      } }, icon(ic), h('span', `${name}${r.items[k] > 1 ? ' ' + r.items[k] : ''}`)) : null;
    clear(this.hud.items!, chip('wide', 'Wide', 'plus'), chip('heart', 'Heart', 'wave'));
  }
  private race(): void {
    const r = this.round!;
    if (r.race()) this.say('The heart races!', 2, 'big');
    else if (!r.racing) this.say('Every delivery charges your heart. When it is full, it can race for a moment.', 4);
  }
  private open(l: Line): void {
    const r = this.round!;
    this.close();
    this.view.selected = l;
    clear(this.hud.card!, r.items.wide && !l.wide ? button('Make wide', () => { this.net.widen(l); this.sound.size(8); this.close(); this.drawItems(); }, { icon: 'plus', cls: 'soft' }) : null,
      button('Remove', () => { this.net.cut(l); this.sound.drop(); this.close(); this.drawItems(); }, { icon: 'trash', cls: 'soft', id: 'cut' }), button(null, () => this.close(), { icon: 'close', cls: 'round', title: 'Close' }));
    this.hud.card!.classList.add('on');
  }
  private close(): void {
    this.view.selected = null;
    this.view.route = null;
    this.asked = null;
    this.hud.card!.classList.remove('on', 'info');
    delete this.hud.card!.dataset.key;
  }

  // ---------------------------------------------------------------- fingers

  private nodeAt(x: number, y: number, reach: number, not?: Node): Node | null {
    let best: Node | null = null;
    let d = reach;
    for (const n of this.net.nodes.values()) {
      if (n === not) continue;
      const p = this.view.toScreen(n.p);
      const e = Math.hypot(p[0] - x, p[1] - y) - (n.kind === 'source' ? 8 : n.kind === 'join' ? -6 : 0);
      if (e < d) {
        d = e;
        best = n;
      }
    }
    return best;
  }
  private lineAt(x: number, y: number, reach: number): { line: Line; at: Pt } | null {
    const w = this.view.toWorld(x, y);
    let best: { line: Line; at: Pt } | null = null;
    let d = reach / this.view.cam.k;
    for (const line of this.net.lines.values()) {
      const n = nearest(w, line.pts);
      if (n.d < d) {
        d = n.d;
        best = { line, at: n.at };
      }
    }
    return best;
  }
  private down(e: PointerEvent): void {
    const r = this.round;
    if (!r || r.over || this.reading) return;
    this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.fingers.size > 1) return this.drop();
    const n = this.nodeAt(e.clientX, e.clientY, 27);
    const from = n ?? this.lineAt(e.clientX, e.clientY, 22);
    if (!from) {
      this.close();
      return;
    }
    this.pen = { from, pts: ['p' in from ? from.p : from.at], moved: false, x: e.clientX, y: e.clientY };
  }
  private move(e: PointerEvent): void {
    const was = this.fingers.get(e.pointerId);
    const r = this.round;
    if (!was || !r) return;
    const now: Pt = [e.clientX, e.clientY];
    if (this.fingers.size > 1) {
      const other = [...this.fingers].find(([k]) => k !== e.pointerId)![1];
      const f = Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(20, Math.hypot(was[0] - other[0], was[1] - other[1]));
      this.view.pinch((now[0] - was[0]) / 2, (now[1] - was[1]) / 2, f, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
      this.fingers.set(e.pointerId, now);
      return;
    }
    this.fingers.set(e.pointerId, now);
    const p = this.pen;
    if (!p || (!p.moved && Math.hypot(now[0] - p.x, now[1] - p.y) < 10)) return;
    if (!p.moved) {
      p.moved = true;
      this.close();
      this.view.aim = null;
      this.drawItems();
    }
    const from = 'p' in p.from ? p.from : undefined;
    const w = this.view.toWorld(now[0], now[1]);
    if (dist(w, p.pts.at(-1)!) > 0.8) p.pts.push(w);
    // running over an organ links it and goes on from there, like stops on a line
    const over = this.nodeAt(now[0], now[1], 11, from);
    if (over && over.kind === 'organ' && !this.net.linesOf(over.id).length && this.link(over)) {
      this.pen = { from: over, pts: [over.p], moved: true, x: now[0], y: now[1] };
      this.view.stroke = { pts: [over.p], to: null, ok: true };
      return;
    }
    const to = this.nodeAt(now[0], now[1], 30, from) ?? this.lineAt(now[0], now[1], 18);
    const far = Math.hypot(now[0] - p.x, now[1] - p.y) > 26;
    const goal = to && far ? ('p' in to ? to.p : to.at) : null;
    this.view.stroke = { pts: goal ? this.shapeOf(p.pts, goal) : this.net.space.holds(p.pts) ? p.pts : this.shapeOf(p.pts, null), to: goal, ok: true };
    this.view.stroke.ok = this.cost() <= r.stock;
  }
  private up(e: PointerEvent): void {
    this.fingers.delete(e.pointerId);
    const p = this.pen;
    const r = this.round;
    if (!p || !r) return;
    if (!p.moved) {
      this.pen = null;
      return this.tap(p.from);
    }
    const from = 'p' in p.from ? p.from : undefined;
    const to = this.view.stroke?.to ? (this.nodeAt(e.clientX, e.clientY, 30, from) ?? this.lineAt(e.clientX, e.clientY, 18)) : null;
    if (to) this.link(to);
    this.drop();
  }
  private drop(): void {
    this.pen = null;
    this.view.stroke = null;
  }
  /** The vessel that a stroke becomes: smooth, and clear of the ones beside it. */
  private shapeOf(pts: Pt[], end: Pt | null): Pt[] {
    let p = this.smooth(pts, end);
    const space = this.net.space;
    if (!space.holds(p)) p = space.way(p[0]!, end ?? [...p].reverse().find((x) => space.inside(x)) ?? p[0]!);
    return end ? apart(p, this.net.lines.values(), space) : p;
  }
  private smooth(pts: Pt[], end: Pt | null): Pt[] {
    const all = end ? [...pts, end] : pts;
    if (all.length < 3) return all;
    const a = all[0]!;
    const b = all.at(-1)!;
    // nearly straight is straight; anything else follows the finger, without the wobble
    if (pathLength(all) < dist(a, b) * 1.09) return [a, b];
    let q = simplify(all, 1.6);
    for (let k = 0; k < 2; k++) q = q.flatMap((p, i): Pt[] => {
      const n = q[i + 1];
      if (!n) return [p];
      const x: Pt = [p[0] * 0.75 + n[0] * 0.25, p[1] * 0.75 + n[1] * 0.25];
      const y: Pt = [p[0] * 0.25 + n[0] * 0.75, p[1] * 0.25 + n[1] * 0.75];
      return i === 0 ? [p, y] : i === q.length - 2 ? [x] : [x, y];
    });
    if (q.at(-1) !== b) q.push(b);
    return q;
  }
  private cost(): number {
    const s = this.view.stroke;
    return s ? pathLength(s.to ? s.pts : this.smooth(s.pts, null)) * this.net.scale : 0;
  }
  private link(to: Node | { line: Line; at: Pt }): boolean {
    const r = this.round!;
    const net = this.net;
    const p = this.pen!;
    if (!('p' in to) && !('p' in p.from) && to.line === p.from.line) return false;
    const end = 'p' in to ? to.p : to.at;
    const pts = this.shapeOf(p.pts, end);
    const short = pathLength(pts) * net.scale - r.stock;
    if (short > 0) {
      this.say(`${Math.ceil(short)} cm short. Remove a vessel, join one nearby${r.energy >= r.price('vessel') && r.phase === 'plan' ? ', or buy more under Grow' : ''}.`, 4, 'bad');
      this.sound.tap();
      return false;
    }
    const a = 'p' in p.from ? p.from : net.join(p.from.line, p.from.at);
    // the first join may have replaced the line that the end lies on
    const b = 'p' in to ? to : net.join(net.lines.get(to.line.id) ?? this.closest(to.at), to.at);
    const l = net.add(a.id, b.id, pts);
    if (!l) for (const n of [a, b]) net.tidy(n.id);
    else {
      this.sound.place();
      if (r.day > 1 || r.phase === 'day') this.toastUntil = Math.min(this.toastUntil, this.view.time + 1.5);
    }
    return !!l;
  }
  private closest(at: Pt): Line {
    return [...this.net.lines.values()].sort((a, b) => nearest(at, a.pts).d - nearest(at, b.pts).d)[0]!;
  }
  private tap(what: Node | { line: Line; at: Pt }): void {
    const r = this.round!;
    const aim = this.view.aim;
    const p = 'p' in what ? this.view.toScreen(what.p) : null;
    if (aim) {
      const line = aim === 'wide' ? ('p' in what ? this.lineAt(p![0], p![1], 40)?.line : what.line) : null;
      const ok = aim === 'wide' ? !!line && this.net.widen(line) : r.heart('p' in what && what.kind !== 'join' ? (this.lineAt(p![0], p![1], 40) ?? what) : what);
      if (ok) {
        this.sound.place();
        this.aimAt(r.items[aim] ? aim : null);
      }
      return;
    }
    if (!('p' in what)) return this.open(what.line);
    if (what.kind !== 'join') this.ask(what);
  }
}

const game = new Game();
if (location.hash === '#test' || import.meta.env.DEV) Object.assign(window, { game });
game.start().catch((e: unknown) => {
  const b = document.getElementById('boot');
  if (b) b.textContent = 'Omloop needs WebGL to draw. Please try a recent version of Chrome.';
  console.error(e);
});
