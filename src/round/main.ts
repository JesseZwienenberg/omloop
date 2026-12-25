import '../ui/style.css';
import './round.css';
import { Sound } from '../audio/sound';
import { dist, nearest, pathLength, simplify, type Pt } from '../sim/geom';
import { button, clear, h, icon, noFling, type IconName } from '../ui/dom';
import { BODIES, type Body } from './bodies';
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
const NOTES = [196, 220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
const read = (k: string): number => { try { return Number(localStorage.getItem('omloop-round-' + k)) || 0; } catch { return 0; } };
const write = (k: string, v: number): void => { try { localStorage.setItem('omloop-round-' + k, String(v)); } catch { /* the preview may not keep anything */ } };

class Game {
  readonly view = new RoundView();
  private readonly sound = new Sound();
  private readonly ui = document.getElementById('ui')!;
  private readonly stage = document.getElementById('stage')!;
  round: Round | null = null;
  private body: Body = BODIES.human;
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
  private get stopped(): boolean { return this.paused || !!this.round?.choice; }

  // ---------------------------------------------------------------- screens

  home(): void {
    this.round = null;
    this.view.inset = { top: 165, bottom: 165 };
    this.view.show(this.body, null);
    const pick = (b: Body, text: string): HTMLElement => h('button.pick', { id: 'play-' + b.id, onclick: () => this.play(b) }, h('b', b.name), h('span', text), h('small', read(b.id) ? `Best: day ${read(b.id + '-day')}, ${read(b.id)} fed` : 'Not played yet'));
    clear(this.ui, h('div.title', h('div.logo', 'Omloop'), h('p', 'Keep a growing body alive for as long as you can.')), h('div.grow', { style: 'pointer-events:none' }), h('div.picks', pick(BODIES.human, 'Start here'), pick(BODIES.octopus, 'Three hearts, eight arms, blue blood')));
  }
  play(b: Body): void {
    this.body = b;
    this.round = new Round(b);
    // the first morning has something to say, so it keeps room for that
    this.view.inset = { top: 144, bottom: 104 };
    this.view.show(b, this.round);
    this.view.aim = null;
    this.paused = false;
    this.speed = 1;
    this.end = 0;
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
      H.toast, h('div.grow', { style: 'pointer-events:none' }), H.tags, H.card, h('div.tray', H.stockbox, H.items, H.race), H.sheet);
    this.drawItems();
    this.say(b.id === 'human' ? 'The thigh needs air. Draw a line from the heart to it.' : 'An arm needs air. Draw a line from a heart to it.', 1e9);
  }
  private pause(on: boolean): void {
    if (!this.round || this.round.over) return;
    this.paused = on;
    clear(this.hud.pause!, icon(on ? 'play' : 'pause'));
    this.hud.pause!.classList.toggle('soft', !on);
    this.hud.pause!.classList.toggle('solid', on);
    if (on) this.say('Paused. You can keep building.', 1e9);
    else this.say('', 0);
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
    H.stock!.textContent = `${Math.floor(r.stock - cost)} cm`;
    H.stockbox!.classList.toggle('no', r.stock - cost < 0);
    H.race!.style.setProperty('--f', `${(r.racing > 0 ? r.racing / 8 : r.charge) * 100}%`);
    H.race!.classList.toggle('ready', r.charge >= 1);
    H.race!.classList.toggle('on', r.racing > 0);
    if (this.toastUntil < this.view.time) H.toast!.classList.remove('on');
    for (const n of r.organs) if (n.alarm > 0.12) {
      const w = r.why(n);
      this.tag(n, { air: 'No way to the heart', sugar: 'No way to the stomach', cells: 'Not enough air cells', sugarcells: 'Not enough sugar cells', crowd: 'The way is too crowded' }[w], 0.3, 'bad');
    }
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
        if (e.linked && r.day > 1) this.say(`The ${(e.node.site?.name ?? 'stomach').toLowerCase()} woke up on your vessel, so it is connected already.`, 4);
        if (e.linked && e.node.id === 'stomach') {
          this.told.add('sugar').add('free');
          this.say('Some organs also want sugar, the yellow squares. The stomach woke up on your vessel, so it is connected already.', 9);
        }
      } else if (e.t === 'event') {
        this.say(`${r.happening.name}. ${r.happening.text}`, 5, 'big');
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
  /** Only the first morning explains anything. */
  private teach(r: Round): void {
    this.view.hint = null;
    if (r.day > 1) return;
    const o = r.organs;
    const once = (k: string, text: string, s: number): void => {
      if (this.told.has(k)) return;
      this.told.add(k);
      this.say(text, s);
    };
    const near = (n: Node): Pt => [...r.nodes.values()].filter((x) => x.cargo === 'air').sort((a, b) => dist(a.p, n.p) - dist(b.p, n.p))[0]!.p;
    if (!r.started) this.view.hint = { from: near(o[0]!), to: o[0]!.p };
    else if (o.length === 1) once('go', 'Cells bring air and come back for more. The dots around an organ are what it still wants.', 1e9);
    else if (!r.linesOf(o[1]!.id).length) {
      once('second', `The ${o[1]!.site!.name.toLowerCase()} wakes up. Connect it too.`, 1e9);
      this.view.hint = { from: near(o[1]!), to: o[1]!.p };
    } else if (!r.sugarOn) once('two', 'Good. Cells find their own way.', 4);
    else if (!r.linesOf('stomach').length) {
      once('sugar', 'Some organs also want sugar, the yellow squares. Connect the stomach to your network. You get 40 cm extra for it.', 1e9);
      this.view.hint = { from: r.nodes.get('stomach')!.p, to: near(r.nodes.get('stomach')!) };
    } else once('free', 'Now it is up to you. An organ with more than six dots gets into trouble.', 9);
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
      if (p === 'wide' || p === 'valve' || p === 'heart') this.say('Tap it at the bottom, then tap where it should go.', 5);
    } }, icon(PRIZES[p].icon), h('b', PRIZES[p].name), h('span', PRIZES[p].text));
    clear(this.hud.sheet!, h('div.box', h('h2', `Day ${r.day}: ${r.happening.name.toLowerCase()}`), h('p', `${r.happening.text} You get ${r.body.more} cm of vessel and some new blood cells. Pick one more thing.`), h('div.two', card(r.choice![0]!), card(r.choice![1]!))));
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
      const why = { air: 'It had no way to the heart.', sugar: 'It had no way to the stomach.', cells: 'All your air cells were on their way. Shorter routes or more cells would have helped.', sugarcells: 'All your sugar cells were on their way. Shorter routes or more cells would have helped.', crowd: 'Cells were stuck in the crowd on the way there. A second route would have helped.' }[r.why(n)];
      const best = read(r.body.id);
      const record = r.score > best;
      if (record) {
        write(r.body.id, r.score);
        write(r.body.id + '-day', r.day);
      }
      this.view.look = null;
      this.say('', 0);
      this.ui.querySelector('.tray')?.remove();
      this.ui.querySelector('.top')?.remove();
      this.view.inset = { top: 20, bottom: 330 };
      clear(this.hud.sheet!, h('div.box.end', h('h2', `The ${n.site!.name.toLowerCase()} fainted on day ${r.day}`), h('p', why), h('div.nums', h('div', h('b.num', r.score), h('span', 'fed')), h('div', h('b.num', r.organs.length), h('span', 'organs awake')), h('div', h('b.num', Math.max(best, r.score)), h('span', record && best ? 'new best' : 'best'))), button('Play again', () => this.play(r.body), { cls: 'solid', id: 'again' }), button('Choose a body', () => this.home(), { cls: 'soft' })));
      this.hud.sheet!.className = 'veil on low';
    }
    if (this.end > 2.4) this.view.replay = Math.min(1, ((this.end - 2.4) % 8) / 6);
  }

  // ---------------------------------------------------------------- tools

  private drawItems(): void {
    const r = this.round!;
    const chip = (k: 'wide' | 'valve' | 'heart', name: string, ic: IconName): HTMLElement | null =>
      r.items[k] ? h('button.chip', { class: this.view.aim === k ? 'on' : '', 'data-item': k, onclick: () => {
        this.close();
        this.view.aim = this.view.aim === k ? null : k;
        this.say(this.view.aim ? { wide: 'Tap the vessel that should be wide.', valve: 'Tap a busy stop or junction.', heart: 'Tap a junction to grow a heart there.' }[k] : '', 1e9);
        if (!this.view.aim) this.toastUntil = 0;
        this.drawItems();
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
    this.view.selected = l;
    clear(this.hud.card!, r.items.wide && !l.wide ? button('Make wide', () => { r.widen(l); this.sound.size(8); this.close(); this.drawItems(); }, { icon: 'plus', cls: 'soft' }) : null,
      button('Remove', () => { r.cut(l); this.sound.drop(); this.close(); this.drawItems(); }, { icon: 'trash', cls: 'soft', id: 'cut' }), button(null, () => this.close(), { icon: 'close', cls: 'round', title: 'Close' }));
    this.hud.card!.classList.add('on');
  }
  private close(): void {
    this.view.selected = null;
    this.hud.card!.classList.remove('on');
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
        if (!r.items[aim]) {
          this.view.aim = null;
          this.toastUntil = 0;
        }
        this.drawItems();
      }
      return;
    }
    if (!('p' in what)) return this.open(what.line);
    if (what.kind === 'organ') this.tag(what, what.site!.name, 3);
    else if (what.id === 'stomach') this.tag(what, `Stomach: ${what.home} of ${what.fleet} cells ready`, 3);
    else if (what.kind === 'source') this.tag(what, `Heart: ${what.home} of ${what.fleet} cells ready`, 3);
  }
}

const game = new Game();
if (location.hash === '#test' || import.meta.env.DEV) Object.assign(window, { game });
game.start().catch((e: unknown) => {
  const b = document.getElementById('boot');
  if (b) b.textContent = 'Omloop needs WebGL to draw. Please try a recent version of Chrome.';
  console.error(e);
});
