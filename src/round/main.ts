import '../ui/style.css';
import './round.css';
import { Sound } from '../audio/sound';
import { dist, nearest, pathLength, simplify, type Pt } from '../sim/geom';
import { button, clear, h, icon, noFling, svg, type IconName } from '../ui/dom';
import { HUMAN } from './bodies';
import { apart } from './route';
import { DAY, Round, type Line, type Node, type Prize } from './sim';
import { RoundView } from './view';

const PRIZES: Record<Prize, { name: string; text: string; icon: IconName }> = {
  wide: { name: '2 wide vessels', text: 'Make two vessels twice as wide. Much more fits through.', icon: 'plus' },
  air: { name: '4 more air cells', text: 'The heart can send more blood at the same time.', icon: 'oxygen' },
  sugar: { name: '3 more sugar cells', text: 'The stomach can send more at the same time.', icon: 'sand' },
  valve: { name: 'A fast valve', text: 'One busy stop or junction lets cells through three times as fast.', icon: 'valve' },
  vessel: { name: 'Extra long vessel', text: '80 cm more to draw with, on top of what every morning brings.', icon: 'flow' },
  heart: { name: 'A second heart', text: 'Grow it on any junction. It has 5 air cells of its own.', icon: 'wave' },
  rush: { name: 'Quick to race', text: 'Your heart is ready to race now, and charges much faster from now on.', icon: 'nerve' },
};
/** The marks on the screen. Each has one meaning, and this is the only place that explains them. */
const mark = (body: string): SVGElement => svg(`<svg viewBox="0 -1 40 40">${body}</svg>`, 'mark');
const organ = '<circle cx="20" cy="20" r="8" fill="#efe6d8"/><circle cx="20" cy="20" r="3" fill="#0d1220"/>';
const MARKS = {
  air: () => mark(organ + '<circle cx="20" cy="5" r="4" fill="#ff6f52"/><circle cx="33" cy="12.5" r="4" fill="#ff6f52"/>'),
  sugar: () => mark(organ + '<rect x="16" y="1.5" width="8" height="8" rx="1.5" fill="#ffd66b"/>'),
  coming: () => mark(organ + '<circle cx="20" cy="5" r="4" fill="#8a4038"/><circle cx="33" cy="12.5" r="4" fill="#8a4038"/>'),
  alarm: () => mark(organ + '<circle cx="20" cy="20" r="16" fill="none" stroke="#5a1826" stroke-width="4"/><path d="M20 4a16 16 0 0116 16 16 16 0 01-16 16" fill="none" stroke="#ff5468" stroke-width="4"/>'),
  line: () => mark('<path d="M2 20h36" stroke="#e8923f" stroke-width="11"/><circle cx="20" cy="20" r="8" fill="#7a3440" stroke="#05070d" stroke-width="3"/><circle cx="20" cy="20" r="16" fill="none" stroke="#ffb547" stroke-width="2"/>'),
  cells: () => mark('<path d="M2 20h36" stroke="#8e2a31" stroke-width="18"/><circle cx="12" cy="15.5" r="4" fill="#ff9a84"/><circle cx="28" cy="24.5" r="3" fill="#8c6bd1"/>'),
  busy: () => mark(organ + '<circle cx="20" cy="20" r="13" fill="none" stroke="#efe6d8" stroke-width="2"/>'),
  clot: () => mark('<path d="M2 20h36" stroke="#8e2a31" stroke-width="12"/><circle cx="20" cy="20" r="9" fill="#6b0f24" stroke="#05070d" stroke-width="3"/><circle cx="20" cy="20" r="16" fill="none" stroke="#ff5468" stroke-width="2"/>'),
  race: () => icon('nerve', 'mark'),
};
/** What each day of the first round adds. */
const NEWS: Record<number, { name: string; text: string; mark: keyof typeof MARKS }> = {
  2: { name: 'New: sugar', text: 'The stomach wakes up and sends sugar. Yellow squares around an organ mean that it wants some.', mark: 'sugar' },
  3: { name: 'New: waiting in line', text: 'Cells pass every organ and junction one by one. Orange means that they wait in line. A second route or a wide vessel helps.', mark: 'line' },
  4: { name: 'New: the racing heart', text: 'Deliveries charge your heart. When the button lights up, tap it, and everything goes faster for 8 seconds.', mark: 'race' },
  5: { name: 'New: clots', text: 'Where blood stands still too long, a clot can close the vessel for a while. Racing the heart flushes it away.', mark: 'clot' },
};
const nameOf = (n: Node): string => (n.site?.name.toLowerCase() ?? (n.kind === 'join' ? 'junction' : n.cargo === 'air' ? 'heart' : 'stomach'));
const NOTES = [196, 220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
const read = (k: string): number => { try { return Number(localStorage.getItem('omloop-round-' + k)) || 0; } catch { return 0; } };
const write = (k: string, v: number): void => { try { localStorage.setItem('omloop-round-' + k, String(v)); } catch { /* the preview may not keep anything */ } };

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

  async start(): Promise<void> {
    await Promise.all([this.view.init(this.stage), document.fonts.load('700 20px Anybody'), document.fonts.load('500 16px Mona')]);
    this.view.onFrame = (dt) => this.tick(dt);
    this.view.onBeat = () => { if (this.round?.started && !this.round.over && !this.stopped) this.sound.beat(70, 90, this.round.racing ? 0.8 : 0.15); };
    addEventListener('pointerdown', () => this.sound.wake(), { capture: true });
    noFling(this.stage);
    this.stage.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', (e) => { this.fingers.delete(e.pointerId); this.drop(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.round?.started && !this.round.over) this.pause(true); });
    addEventListener('keydown', (e) => { if (e.key === ' ' && this.round) { e.preventDefault(); this.pause(!this.paused); } });
    this.home();
    document.getElementById('boot')?.remove();
  }
  /** Time also stands still while you decide where a prize goes. */
  private get stopped(): boolean { return this.paused || !!this.round?.choice || !!this.view.aim; }

  // ---------------------------------------------------------------- screens

  home(): void {
    this.round = null;
    this.asked = null;
    this.view.inset = { top: 165, bottom: 210 };
    this.view.show(HUMAN, null);
    const best = read('human');
    const learned = this.learned;
    clear(this.ui, h('div.title', h('div.logo', 'Omloop'), h('p', 'Every organ needs blood. Keep them all fed for as long as you can.')), h('div.grow', { style: 'pointer-events:none' }), h('div.picks',
      best ? h('p.best', `Best so far: ${best} deliveries, day ${read('human-day')}`) : null,
      button(learned ? 'Play' : 'Play, one new thing each day', () => this.play(!learned), { cls: 'solid', id: 'play' }),
      h('div.row', button(learned ? 'Play with lessons' : 'Skip the lessons', () => this.play(learned), { cls: 'soft grow', id: 'other' }), button('How it works', () => this.explain(), { cls: 'soft grow', id: 'how' }))), h('div.veil', { id: 'help' }));
  }
  /** The lessons are over once you have seen the day that brings the last new thing. */
  private known = false;
  private get learned(): boolean { return this.known || read('learned') > 0; }
  private explain(): void {
    const box = this.ui.querySelector('#help')!;
    const row = (m: keyof typeof MARKS, text: string): HTMLElement => h('div.sign', MARKS[m](), h('span', text));
    clear(box, h('div.box.rules', h('h2', 'How it works'),
      row('air', 'A red dot is a request for air, from the heart.'),
      row('sugar', 'A yellow square is a request for sugar, from the stomach.'),
      row('coming', 'A dark dot or square is already on its way.'),
      row('alarm', 'With more than six requests a ring starts to fill. When it is full, the organ faints and the round ends.'),
      row('cells', 'Bright cells are full. Purple cells are empty and go back for more.'),
      row('line', 'Orange means that cells wait in line. They pass organs and junctions one by one.'),
      row('busy', 'A bright ring means that this organ asks for more today.'),
      h('p', 'Tap an organ to see its route and what slows it down. Tap a vessel to remove it, and you get its length back.'),
      button('Got it', () => { box.className = 'veil'; }, { cls: 'solid', id: 'gotit' })));
    box.className = 'veil on';
  }
  play(lessons: boolean): void {
    this.round = new Round(HUMAN, Math.random, lessons);
    // the first morning has something to say, so it keeps room for that
    this.view.inset = { top: 144, bottom: 104 };
    this.view.show(HUMAN, this.round);
    this.view.aim = null;
    this.paused = false;
    this.speed = 1;
    this.end = 0;
    this.asked = null;
    this.tags.clear();
    this.told.clear();
    const H = (this.hud = {
      day: h('b.num'), what: h('span'), score: h('b.num'), track: h('i'), toast: h('div.toast2'), tags: h('div.tags'), stock: h('b.num'), stockbox: h('div.stock'), items: h('div.items'), card: h('div.linecard'), sheet: h('div.veil'),
      pause: button(null, () => this.pause(!this.paused), { icon: 'pause', cls: 'round soft', title: 'Pause' }),
      fast: button('1x', () => { this.speed = this.speed === 1 ? 2 : 1; this.hud.fast!.textContent = this.speed + 'x'; }, { cls: 'soft fast', title: 'Speed' }),
      race: h('button.race', { 'aria-label': 'Let the heart race', onclick: () => this.race() }, icon('nerve'), h('span', 'Race')),
    });
    H.stockbox!.append(h('span', 'Vessel'), H.stock!);
    clear(this.ui,
      h('div.top', button(null, () => this.home(), { icon: 'back', cls: 'round', title: 'Stop this round' }), h('div.when', H.day, H.what, h('div.track2', H.track)), h('div.fed', H.score, h('span', 'fed')), H.fast, H.pause),
      H.toast, h('div.grow', { style: 'pointer-events:none' }), H.tags, H.card, h('div.tray', H.stockbox, H.items, H.race), H.sheet, h('div.veil', { id: 'help' }));
    this.drawItems();
    this.say('The thigh wants air. Draw a line from the heart to it.', 1e9);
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
    H.day!.textContent = `Day ${r.day}`;
    H.what!.textContent = r.night ? 'Night. Time to rebuild.' : r.happening.name;
    H.track!.style.width = `${(r.clock / DAY) * 100}%`;
    H.track!.className = r.night ? 'night' : r.busy && r.happening.groups.length ? 'busy' : '';
    H.score!.textContent = String(r.score);
    const cost = this.pen?.moved && this.view.stroke ? this.cost() : 0;
    H.stock!.textContent = cost ? `${Math.ceil(cost)} of ${Math.floor(r.stock)} cm` : `${Math.floor(r.stock)} cm`;
    H.race!.style.display = r.has('race') ? '' : 'none';
    this.follow(r);
    H.stockbox!.classList.toggle('no', r.stock - cost < 0);
    H.race!.style.setProperty('--f', `${(r.racing > 0 ? r.racing / 8 : r.charge) * 100}%`);
    H.race!.classList.toggle('ready', r.charge >= 1);
    H.race!.classList.toggle('on', r.racing > 0);
    if (this.toastUntil < this.view.time) H.toast!.classList.remove('on');
    for (const n of r.organs) if (n.alarm > 0.12) {
      const w = r.why(n);
      this.tag(n, { air: 'No way to the heart', sugar: 'No way to the stomach', cells: 'Not enough air cells', sugarcells: 'Not enough sugar cells', crowd: 'Cells wait in line' }[w], 0.3, 'bad');
    }
    // how many cells are ready to go
    if (r.started) for (const n of r.nodes.values()) if (n.kind === 'source' && !(this.tags.get(n.id) && n.id === 'stomach' && r.t - n.born < 5))
      this.tag(n, `${n.home} ready`, 0.3, n.home ? 'ready' : 'none');
    for (const [id, t] of this.tags) {
      const n = r.nodes.get(id);
      if (!n || t.until < this.view.time) {
        t.el.remove();
        this.tags.delete(id);
        continue;
      }
      const [x, y] = this.view.toScreen(n.p);
      const w = t.el.offsetWidth / 2 + 6;
      t.el.style.transform = `translate(${Math.min(this.view.w - w, Math.max(w, x))}px, ${y + 27 * this.view.mark}px) translateX(-50%)`;
    }
  }
  private listen(r: Round): void {
    for (const e of r.events.splice(0)) {
      if (e.t === 'fed') {
        if (this.view.time - this.lastNote > 0.07) {
          this.lastNote = this.view.time;
          const i = r.organs.indexOf(e.node);
          this.sound.note(NOTES[i % NOTES.length]! * (e.cargo === 'sugar' ? 2 : 1), 0.04);
        }
      } else if (e.t === 'wake') {
        this.view.free = false;
        this.sound.phase();
        this.tag(e.node, e.node.site?.name ?? 'Stomach', 6);
        if (e.linked && e.node.id !== 'stomach') this.say(`The ${(e.node.site?.name ?? 'stomach').toLowerCase()} woke up on your vessel, so it is connected already.`, 4);
        if (e.linked && e.node.id === 'stomach') {
          this.told.add('sugar');
          this.say('The stomach woke up on your vessel, so it is connected already.', 9);
        }
      } else if (e.t === 'event') {
        this.say(`${r.happening.name}. ${r.happening.text}`, 6, 'big');
        this.sound.go();
      } else if (e.t === 'night') this.sound.drop();
      else if (e.t === 'dawn') this.morning();
      else if (e.t === 'warn') this.sound.fail();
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
    const o = r.organs;
    const once = (k: string, text: string, s: number): void => {
      if (this.told.has(k)) return;
      this.told.add(k);
      this.say(text, s);
    };
    const heart = r.nodes.get('heart0')!.p;
    const st = r.nodes.get('stomach');
    if (!r.started) this.view.hint = { from: heart, to: o[0]!.p };
    else if (st && !r.linesOf('stomach').length) {
      once('sugar', 'The stomach sends sugar, the yellow squares. Connect it to your network. You get 40 cm extra for it.', 1e9);
      if (!r.reaches(st, 'air')) this.view.hint = { from: st.p, to: heart };
    } else if (r.lessons && r.day === 1) {
      if (o.length === 1) once('go', 'Red dots are what an organ wants. Cells bring it and come back for more.', 1e9);
      else if (!r.linesOf(o[1]!.id).length) {
        once('second', `The ${nameOf(o[1]!)} wakes up. Connect it too.`, 1e9);
        this.view.hint = { from: heart, to: o[1]!.p };
      } else if (r.intro) once('two', 'You can also start a line from any organ or vessel.', 1e9);
      else once('free', 'More organs will wake up. Connect each of them before it has more than six dots.', 9);
    } else if (this.told.has('sugar')) {
      if (!this.told.has('linked')) this.toastUntil = Math.min(this.toastUntil, this.view.time + 2);
      this.told.add('linked');
    } else if (r.day === 1) once('free', 'Tap an organ if you want to know what slows it down.', 5);
  }

  // ---------------------------------------------------------------- asking an organ

  private ask(n: Node): void {
    this.close();
    this.asked = n;
    this.view.inset.bottom = 176;
    this.hud.card!.classList.add('on', 'info');
    this.follow(this.round!);
  }
  /** Keeps the card true while cells move. */
  private follow(r: Round): void {
    const n = this.asked;
    if (!n) return;
    if (!r.nodes.has(n.id)) return this.close();
    const card = this.hud.card!;
    let text: string;
    let good = false;
    this.view.route = null;
    if (n.kind === 'source') {
      const what = n.cargo === 'air' ? 'air' : 'sugar';
      text = n.home ? `${n.home} of ${n.fleet} ${what} cells are ready. The others are on their way.` : `All ${n.fleet} ${what} cells are on their way. Short routes bring them back sooner.`;
      good = n.home > 0;
    } else {
      const count = (c: 'air' | 'sugar'): number => n.wants.filter((w) => w.cargo === c).length;
      const why = r.why(n);
      const main = why === 'sugar' || why === 'sugarcells' || (!count('air') && count('sugar')) ? 'sugar' : 'air';
      const { lines, slow } = r.route(n, main);
      this.view.route = { lines: new Set(lines), slow };
      const wants = [count('air') ? `${count('air')} air` : '', count('sugar') ? `${count('sugar')} sugar` : ''].filter(Boolean).join(' and ');
      if (why === 'air') text = 'No vessel leads here from the heart. Draw one.';
      else if (why === 'sugar') text = 'It wants sugar, but no vessel leads here from the stomach.';
      else if (!wants) [text, good] = ['It has everything it wants.', true];
      else if (why === 'cells' || why === 'sugarcells') text = `It wants ${wants}, but all ${main} cells are on their way. Make routes shorter, or pick more cells in the morning.`;
      else if (slow) text = `It wants ${wants}. Cells wait in line at the ${nameOf(slow)}. Draw a route around it, or use a wide vessel there.`;
      else [text, good] = [`It wants ${wants}, and cells are coming.`, true];
    }
    const name = nameOf(n);
    const key = name + text;
    if (card.dataset.key === key) return;
    card.dataset.key = key;
    clear(card, h('div.tellme', { class: good ? '' : 'tight' }, h('b', name[0]!.toUpperCase() + name.slice(1)), h('span', text)), button(null, () => this.close(), { icon: 'close', cls: 'round', title: 'Close' }));
  }

  // ---------------------------------------------------------------- morning and the end

  private morning(): void {
    const r = this.round!;
    this.view.inset.top = 96;
    this.drop();
    this.close();
    this.sound.phase();
    const card = (p: Prize): HTMLElement => h('button.prize', { 'data-prize': p, onclick: () => {
      r.take(p);
      this.sound.place();
      this.hud.sheet!.className = 'veil';
      clear(this.hud.sheet!);
      this.drawItems();
      if ((p === 'wide' || p === 'valve' || p === 'heart') && this.canPlace(p)) this.aimAt(p);
    } }, icon(PRIZES[p].icon), h('b', PRIZES[p].name), h('span', PRIZES[p].text));
    if (r.day >= 5) {
      this.known = true;
      write('learned', 1);
    }
    const news = r.lessons ? NEWS[r.day] : undefined;
    clear(this.hud.sheet!, h('div.box', h('h2', `Day ${r.day}: ${r.happening.name.toLowerCase()}`), h('p', r.happening.text),
      news ? h('div.news', MARKS[news.mark](), h('div', h('b', news.name), h('span', news.text))) : null,
      h('p', h('b', 'Pick one prize'), ` on top of ${r.body.more} cm of vessel and 2 new cells.`), h('div.two', card(r.choice![0]!), card(r.choice![1]!))));
    this.hud.sheet!.className = 'veil on';
  }
  private ending(dt: number): void {
    const r = this.round!;
    const n = r.over!;
    if (!this.end) {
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
      const best = read('human');
      const record = r.score > best;
      if (record) {
        write('human', r.score);
        write('human-day', r.day);
      }
      this.view.look = null;
      this.say('', 0);
      this.ui.querySelector('.tray')?.remove();
      this.ui.querySelector('.top')?.remove();
      this.view.inset = { top: 20, bottom: 330 };
      clear(this.hud.sheet!, h('div.box.end', h('h2', `The ${n.site!.name.toLowerCase()} fainted on day ${r.day}`), h('p', why), h('div.nums', h('div', h('b.num', r.score), h('span', 'fed')), h('div', h('b.num', r.organs.length), h('span', 'organs awake')), h('div', h('b.num', Math.max(best, r.score)), h('span', record && best ? 'new best' : 'best'))), button('Play again', () => this.play(r.lessons && !this.learned), { cls: 'solid', id: 'again' }), button('Back to the start', () => this.home(), { cls: 'soft' })));
      this.hud.sheet!.className = 'veil on low';
    }
    if (this.end > 2.4) this.view.replay = Math.min(1, ((this.end - 2.4) % 8) / 6);
  }

  private reason(r: Round, n: Node): string {
    const why = r.why(n);
    if (why === 'air') return 'No vessel led there from the heart.';
    if (why === 'sugar') return 'It wanted sugar, but no vessel led there from the stomach.';
    if (why === 'cells' || why === 'sugarcells') return `All your ${why === 'cells' ? 'air' : 'sugar'} cells were on their way. Shorter routes or more cells would have helped.`;
    const slow = r.route(n, n.wants.filter((w) => w.cargo === 'sugar').length > n.wants.length / 2 ? 'sugar' : 'air').slow;
    return `Cells waited in line at ${slow ? 'the ' + nameOf(slow) : 'the stops on the way'}. A second route would have helped.`;
  }

  // ---------------------------------------------------------------- tools

  private canPlace(k: 'wide' | 'valve' | 'heart'): boolean {
    const r = this.round!;
    return k === 'heart' ? [...r.nodes.values()].some((n) => n.kind === 'join') : r.lines.size > 0;
  }
  /** Time stands still until you tap a place, or put the prize away for later. */
  private aimAt(k: 'wide' | 'valve' | 'heart' | null): void {
    this.close();
    this.view.aim = k;
    if (k) this.say(k === 'heart' && !this.canPlace(k) ? 'A heart needs a junction. Join one vessel to another first.' : { wide: 'Tap the vessel that should be wide.', valve: 'Tap the organ or junction where cells wait in line.', heart: 'Tap a junction to grow a heart there.' }[k], 1e9);
    else this.toastUntil = 0;
    this.drawItems();
    if (!k) return;
    clear(this.hud.card!, button('Keep it for later', () => this.aimAt(null), { cls: 'soft', id: 'later' }));
    this.hud.card!.classList.add('on');
  }

  private drawItems(): void {
    const r = this.round!;
    const chip = (k: 'wide' | 'valve' | 'heart', name: string, ic: IconName): HTMLElement | null =>
      r.items[k] ? h('button.chip', { class: this.view.aim === k ? 'on' : '', 'data-item': k, onclick: () => {
        this.aimAt(this.view.aim === k ? null : k);
      } }, icon(ic), h('span', `${name}${r.items[k] > 1 ? ' ' + r.items[k] : ''}`)) : null;
    clear(this.hud.items!, chip('wide', 'Wide', 'plus'), chip('valve', 'Valve', 'valve'), chip('heart', 'Heart', 'wave'));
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
    clear(this.hud.card!, r.items.wide && !l.wide ? button('Make wide', () => { r.widen(l); this.sound.size(8); this.close(); this.drawItems(); }, { icon: 'plus', cls: 'soft' }) : null,
      button('Remove', () => { r.cut(l); this.sound.drop(); this.close(); this.drawItems(); }, { icon: 'trash', cls: 'soft', id: 'cut' }), button(null, () => this.close(), { icon: 'close', cls: 'round', title: 'Close' }));
    this.hud.card!.classList.add('on');
  }
  private close(): void {
    this.view.selected = null;
    this.view.route = null;
    this.asked = null;
    if (this.view.inset.bottom === 176) this.view.inset.bottom = 104;
    this.hud.card!.classList.remove('on', 'info');
    delete this.hud.card!.dataset.key;
  }

  // ---------------------------------------------------------------- fingers

  private nodeAt(x: number, y: number, reach: number, not?: Node): Node | null {
    let best: Node | null = null;
    let d = reach;
    for (const n of this.round!.nodes.values()) {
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
    for (const line of this.round!.lines.values()) {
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
    if (!r || r.over || r.choice) return;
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
    if (over && over.kind === 'organ' && !r.linesOf(over.id).length && this.link(over)) {
      this.pen = { from: over, pts: [over.p], moved: true, x: now[0], y: now[1] };
      this.view.stroke = { pts: [over.p], to: null, ok: true };
      return;
    }
    const to = this.nodeAt(now[0], now[1], 30, from) ?? this.lineAt(now[0], now[1], 18);
    const far = Math.hypot(now[0] - p.x, now[1] - p.y) > 26;
    const goal = to && far ? ('p' in to ? to.p : to.at) : null;
    this.view.stroke = { pts: goal ? this.shapeOf(p.pts, goal) : p.pts, to: goal, ok: true };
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
    const p = this.smooth(pts, end);
    return end ? apart(p, this.round!.lines.values()) : p;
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
    return s ? pathLength(s.to ? s.pts : this.smooth(s.pts, null)) : 0;
  }
  private link(to: Node | { line: Line; at: Pt }): boolean {
    const r = this.round!;
    const p = this.pen!;
    if (!('p' in to) && !('p' in p.from) && to.line === p.from.line) return false;
    const end = 'p' in to ? to.p : to.at;
    const pts = this.shapeOf(p.pts, end);
    const short = pathLength(pts) - r.stock;
    if (short > 0) {
      this.say(`${Math.ceil(short)} cm short. Remove a vessel to get it back, or join one nearby.`, 4, 'bad');
      this.sound.tap();
      return false;
    }
    const a = 'p' in p.from ? p.from : r.join(p.from.line, p.from.at);
    // the first join may have replaced the line that the end lies on
    const b = 'p' in to ? to : r.join(r.lines.get(to.line.id) ?? this.closest(to.at), to.at);
    const l = r.add(a.id, b.id, pts);
    if (!l) for (const n of [a, b]) r.tidy(n.id);
    else {
      this.sound.place();
      if (r.day > 1 || this.told.has('free')) this.toastUntil = Math.min(this.toastUntil, this.view.time + 1.5);
    }
    return !!l;
  }
  private closest(at: Pt): Line {
    return [...this.round!.lines.values()].sort((a, b) => nearest(at, a.pts).d - nearest(at, b.pts).d)[0]!;
  }
  private tap(what: Node | { line: Line; at: Pt }): void {
    const r = this.round!;
    const aim = this.view.aim;
    const p = 'p' in what ? this.view.toScreen(what.p) : null;
    if (aim) {
      const line = aim === 'wide' ? ('p' in what ? this.lineAt(p![0], p![1], 40)?.line : what.line) : null;
      const node = 'p' in what ? what : null;
      const ok = aim === 'wide' ? !!line && r.widen(line) : aim === 'valve' ? !!node && r.valve(node) : !!node && r.heart(node);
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
