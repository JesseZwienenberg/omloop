import './world.css';
import type { App, Factory, Screen } from '../ui/app';
import { button, clear, h, icon } from '../ui/dom';
import { dist, pathLength, segDist, type Pt } from '../sim/geom';
import { advise, nameOf, type Advice } from './coach';
import { LESSONS, World } from './days';
import { CAP, Network, smooth, type Line, type NetData } from './network';
import { depthOf, gateOf, HEART, parentOf, place, zone } from './places';
import { grip, RING, spotOf, WorldView } from './view';

interface End {
  node?: string;
  line?: Line;
  at: Pt;
  /** Nothing is there yet: the line ends in a new junction. */
  fresh?: boolean;
}
interface Drag {
  id: number;
  x: number;
  y: number;
  from: End | null;
  /** A place or part under the finger that a tap would go into. */
  door: string | null;
  pts: Pt[] | null;
  to: End | null;
  hold: number;
  moving: { id: string; old: NetData } | null;
  lost: boolean;
}
const fmt = (n: number): string => String(Math.round(n * 10) / 10);

export const worldScreen = (app: App): Factory => () => new WorldPlay(app);

export class WorldPlay implements Screen {
  readonly el: HTMLElement;
  readonly world: World;
  readonly view: WorldView;
  private past: NetData[] = [];
  private drag: Drag | null = null;
  private help = false;
  private asked: string | null = null;
  tip: Advice | null = null;
  sheet: 'none' | 'evening' | 'menu' = 'none';
  private paid = 0;
  private readonly hud = h('div.hud');
  private readonly labels = h('div', { id: 'labels' });
  readonly dock = h('div.dock');
  private readonly over = h('div');
  private tags: { el: HTMLElement; id: string; open: boolean; at: Pt; below: boolean }[] = [];
  private readonly off: (() => void)[] = [];

  constructor(private readonly app: App) {
    this.world = new World(app.store.data.world);
    this.view = new WorldView(app.scene, this.world);
    this.view.onBeat = () => app.sound.beat(64, 90, 0.06);
    this.view.onFrame = () => this.place();
    this.el = h('div.screen.pass.world', this.labels, this.hud, this.dock, this.over);
    if (this.world.evening) this.sheet = 'evening';
    this.listen();
    this.ui();
    requestAnimationFrame(() => {
      this.measure();
      this.view.look(this.world.focus, true);
    });
  }
  leave(): void {
    this.off.forEach((f) => f());
    this.save();
    this.view.destroy();
  }
  back(): boolean {
    if (this.sheet === 'menu') this.show('none');
    else if (this.view.selected || this.view.picked) this.pick(null);
    else if (this.world.focus !== 'body' && !this.world.net.free) this.look(parentOf(this.world.focus));
    else return false;
    return true;
  }
  private save(): void {
    this.app.store.data.world = this.world.save();
    this.app.store.save();
  }

  // ---------------------------------------------------------------- changing the network

  /** Every change goes through here. It is undone at once when there is not enough vessel for it. */
  private change(fn: () => void): boolean {
    const { net } = this.world;
    const old = net.data();
    const was = net.used;
    fn();
    if (net.used > this.world.stock && net.used > was) {
      const miss = net.used - this.world.stock;
      net.load(old);
      this.app.sound.drop();
      this.app.toast(`You are ${miss} vessel short. ${this.world.day ? 'Make a line thinner, or buy more with energy.' : 'Make a line thinner or shorter first.'}`, 3200);
      this.ui();
      return false;
    }
    net.solve();
    this.past.push(old);
    if (this.past.length > 60) this.past.shift();
    this.asked = null;
    this.view.picked = null;
    const sel = net.lineOf(this.view.selected);
    // back to the card that says what is next
    if (!sel || this.world.fed || (this.world.teaching?.guide && !net.jams.has(sel.id))) this.view.selected = null;
    if (this.world.fed) this.help = false;
    this.done();
    return true;
  }
  private done(): void {
    this.view.rebuild();
    this.save();
    this.ui();
  }
  private pick(line: string | null, join: string | null = null): void {
    this.view.selected = line;
    this.view.picked = join;
    this.asked = null;
    this.ui();
  }
  look(z: string): void {
    this.world.focus = z;
    this.view.selected = this.view.picked = null;
    this.asked = null;
    this.app.sound.tap();
    this.ui();
    this.measure();
    this.view.look(z);
    this.save();
  }
  private show(s: WorldPlay['sheet']): void {
    this.sheet = s;
    this.ui();
  }

  // ---------------------------------------------------------------- touch and mouse

  private near(p: Pt, px: number): string | null {
    const { net, focus } = this.world;
    const ids = [
      ...Object.keys(net.joins).filter((id) => net.joins[id]!.zone === focus),
      ...(focus === 'body' ? ['heart', ...net.parts] : [gateOf(focus), ...zone(focus).places.map((q) => q.id)]),
    ];
    let best: string | null = null;
    let d = px / this.view.cam.k;
    for (const id of ids) {
      const e = dist(net.at(id), p) * (id === 'heart' ? 0.75 : 1);
      if (e < d) {
        d = e;
        best = id;
      }
    }
    return best;
  }
  private nearLine(p: Pt, px: number): { line: Line; at: Pt } | null {
    let best: { line: Line; at: Pt } | null = null;
    let d = px / this.view.cam.k;
    for (const line of this.world.net.lines) {
      if (line.zone !== this.world.focus) continue;
      for (let i = 1; i < line.pts.length; i++) {
        const [a, b] = [line.pts[i - 1]!, line.pts[i]!];
        const s = segDist(p, a, b);
        if (s.d >= d) continue;
        d = s.d;
        best = { line, at: [a[0] + (b[0] - a[0]) * s.t, a[1] + (b[1] - a[1]) * s.t] };
      }
    }
    return best;
  }
  private badge(p: Pt, px: number): string | null {
    return this.world.focus === 'body' ? this.world.net.parts.find((id) => dist(zone(id).c, p) < px / this.view.cam.k) ?? null : null;
  }
  /** Where the line that is being drawn would end. */
  private target(p: Pt): End | null {
    const from = this.drag!.from!;
    const n = this.near(p, this.world.teaching?.guide ? 42 : 31);
    if (n && n !== from.node) return { node: n, at: this.world.net.at(n) };
    const b = this.badge(p, 34);
    if (b && b !== from.node) return { node: b, at: zone(b).gate };
    const l = this.nearLine(p, 19);
    return l && l.line !== from.line && l.line.a !== from.node && l.line.b !== from.node ? { line: l.line, at: l.at } : null;
  }
  private listen(): void {
    const cv = this.app.scene.app.canvas;
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions): void => {
      cv.addEventListener(t, f, o);
      this.off.push(() => cv.removeEventListener(t, f, o));
    };
    const at = (e: MouseEvent): Pt => {
      const r = cv.getBoundingClientRect();
      return this.view.toWorld(e.clientX - r.left, e.clientY - r.top);
    };
    on('pointerdown', (e) => {
      if (this.drag || this.sheet !== 'none' || (e.pointerType === 'mouse' && e.button)) return;
      cv.setPointerCapture(e.pointerId);
      const { net, focus } = this.world;
      const p = at(e);
      const door = this.badge(p, 25);
      let node = door ? null : this.near(p, 27);
      let line = door ? null : this.nearLine(p, 18);
      // clearly on a line, and not on the dot next to it
      if (node && line && dist(line.at, p) + 11 / this.view.cam.k < dist(net.at(node), p)) node = null;
      if (node) line = null;
      const inner = node && focus !== 'body' && zone(focus).places.some((q) => q.id === node) ? node : null;
      const d: Drag = {
        id: e.pointerId, x: e.clientX, y: e.clientY, pts: null, to: null, moving: null, lost: false, hold: 0,
        door: door ?? (focus === 'body' && node && depthOf(node) === 1 && !net.joins[node] && node !== 'heart' ? node : inner),
        from: door ? { node: door, at: zone(door).gate } : node ? { node, at: net.at(node) } : line,
      };
      if (node && net.joins[node])
        d.hold = window.setTimeout(() => {
          d.moving = { id: node!, old: net.data() };
          this.view.selected = null;
          this.view.picked = node;
          this.app.sound.snap();
        }, 340);
      this.drag = d;
    });
    on('pointermove', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const p = at(e);
      if (d.moving) {
        this.world.net.move(d.moving.id, p);
        return;
      }
      if (!d.pts) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9) return;
        clearTimeout(d.hold);
        if (!d.from) {
          d.lost = true;
          return;
        }
        d.pts = [d.from.at];
        this.view.selected = this.view.picked = null;
        this.ui();
      }
      const last = d.pts[d.pts.length - 1]!;
      if (dist(p, last) > 7 / this.view.cam.k) d.pts.push(p);
      const had = d.to;
      d.to = this.target(p);
      if (d.to && (d.to.node ?? d.to.line) !== (had?.node ?? had?.line)) this.app.sound.snap();
      this.view.stroke = { pts: [...d.pts, ...(d.to ? [] : [p])], to: d.to?.at ?? null };
      const uses = Math.round(Network.length({ pts: this.view.stroke.to ? [...d.pts, this.view.stroke.to] : this.view.stroke.pts, zone: this.world.focus }));
      this.uses.textContent = `Uses ${uses}`;
      this.uses.classList.toggle('no', uses > this.world.left);
      this.uses.style.transform = `translate(-50%, -50%) translate(${e.clientX}px, ${e.clientY - 58}px)`;
      if (!this.uses.isConnected) this.labels.appendChild(this.uses);
    });
    const end = (e: PointerEvent, dropped: boolean): void => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      clearTimeout(d.hold);
      this.uses.remove();
      this.view.stroke = null;
      const { net } = this.world;
      if (d.moving) {
        const now = net.data();
        net.load(d.moving.old);
        this.drag = null;
        if (dropped) this.change(() => net.load(now));
        return;
      }
      if (!dropped) this.drag = null;
      else if (d.lost) {
        this.drag = null;
        this.app.toast(net.free ? 'Start on the pulsing dot or on a line.' : this.world.focus === 'body' ? 'Start on the heart, a dot or a line.' : 'Start on a dot or a line.');
      } else if (!d.pts) {
        this.drag = null;
        this.tap(d);
      } else {
        const to = this.target(at(e));
        this.drag = null;
        this.draw(d, to, at(e));
      }
    };
    on('pointerup', (e) => end(e, true));
    on('pointercancel', (e) => end(e, false));
    on('contextmenu', (e) => e.preventDefault());
    let wheel = 0;
    on('wheel', (e) => {
      e.preventDefault();
      if (this.drag || this.sheet !== 'none' || this.world.net.free || performance.now() < wheel || Math.abs(e.deltaY) < 8) return;
      const { net, focus } = this.world;
      if (e.deltaY > 0) {
        if (focus !== 'body') this.look(parentOf(focus));
        else return;
      } else {
        const p = at(e);
        const id = focus === 'body' ? this.badge(p, 90) : zone(focus).places.find((q) => net.opened.has(q.id) && dist(q.p, p) < 60 / this.view.cam.k)?.id;
        if (!id) return;
        this.look(id);
      }
      wheel = performance.now() + 650;
    }, { passive: false });
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') this.back();
      else if ((e.ctrlKey || e.metaKey) && e.key === 'z') this.undo();
      else if (e.key === '+' || e.key === '=') this.resize(1);
      else if (e.key === '-') this.resize(-1);
      else if (e.key === 'Delete' || e.key === 'Backspace') this.cut();
    };
    const size = (): void => {
      this.app.scene.resize();
      this.measure();
      this.view.look(this.world.focus, true);
    };
    addEventListener('keydown', key);
    addEventListener('resize', size);
    this.off.push(() => removeEventListener('keydown', key), () => removeEventListener('resize', size), () => clearTimeout(this.drag?.hold));
  }
  private readonly uses = h('div.tag.uses');

  private tap(d: Drag): void {
    const { net, focus } = this.world;
    if (d.door) {
      if (focus === 'body' || net.opened.has(d.door)) this.look(d.door);
      else {
        this.view.selected = this.view.picked = null;
        this.asked = d.door;
        this.app.sound.tap();
        this.ui();
      }
      return;
    }
    if (d.from?.node && net.joins[d.from.node]) this.pick(null, d.from.node);
    else if (d.from?.line) {
      this.app.sound.tap();
      this.pick(d.from.line.id);
    } else this.pick(null);
  }
  private draw(d: Drag, to: End | null, p: Pt): void {
    const { net, focus } = this.world;
    const from = d.from!;
    const k = this.view.cam.k;
    if (!to) {
      if (this.world.teaching?.guide) return void this.app.toast('Let go on a dot, a ring or a line.');
      if (dist(from.at, p) < 34 / k) return;
      to = { at: p, fresh: true };
    }
    const end = to;
    let pts = [...d.pts!.filter((q, i) => !i || dist(q, end.at) > 12 / k), end.at];
    pts = pathLength(pts) < dist(pts[0]!, end.at) * 1.1 ? [pts[0]!, end.at] : smooth(pts, 4);
    if (pts.length === 2 && from.node && end.node && net.lines.some((l) => l.pts.length === 2 && ((l.a === from.node && l.b === end.node) || (l.a === end.node && l.b === from.node))))
      return void this.app.toast('These are already connected. Tap the line to make it thicker.');
    if (this.change(() => {
      const a = from.node ?? net.split(from.line!, from.at);
      const b = end.fresh ? net.join(end.at, focus) : end.node ?? net.split(end.line!, end.at);
      net.add(a, b, net.around(pts, focus, [a, b]), focus);
    })) this.app.sound.place();
  }
  private undo(): void {
    const p = this.past.pop();
    if (!p) return;
    this.world.net.load(p);
    this.view.selected = this.view.picked = null;
    this.app.sound.drop();
    this.done();
  }
  private resize(by: number): void {
    const l = this.world.net.lineOf(this.view.selected);
    if (!l || l.size + by < 1 || l.size + by > this.world.max) return;
    if (this.change(() => void (l.size += by))) this.app.sound.size(l.size);
  }
  private cut(): void {
    const { net } = this.world;
    const l = net.lineOf(this.view.selected);
    const j = this.view.picked;
    if (l || j) this.change(() => (l ? net.remove(l) : net.removeJoin(j!)));
  }

  // ---------------------------------------------------------------- panels

  private measure(): void {
    const top = this.hud.offsetHeight;
    const wide = matchMedia('(min-width: 900px) and (min-height: 480px)').matches;
    this.view.inset = wide ? { top: 16, bottom: 16, left: 400 } : { top: top + 4, bottom: Math.max(150, this.dock.offsetHeight - 8), left: 0 };
  }
  private ui(): void {
    const w = this.world;
    const { net } = w;
    const t = w.teaching;
    const over = w.left < 0;
    this.tip = w.fed && !over ? null : t?.guide || this.help ? advise(w) : null;
    this.view.hint = this.tip && this.sheet === 'none' ? this.tip : null;
    const focus = w.focus;
    const title = focus === 'body' ? (w.today && !w.evening ? `${w.today.name}: ${w.today.what[0]!.toLowerCase()}${w.today.what.slice(1)}` : 'The whole body') : depthOf(focus) === 1 ? zone(focus).name : place(focus).name;
    const trail = focus === 'body' ? (w.day ? `Day ${w.day}` : `Lesson ${Math.min(w.lesson + 1, LESSONS.length)} of ${LESSONS.length}`) : ['Body', ...focus.split('.').slice(0, -1).map((_, i, a) => zone(a.slice(0, i + 1).join('.')).name)].join('  ›  ');
    const out = focus !== 'body' && !net.free;
    clear(this.hud,
      h('div.row',
        button(null, () => (out ? this.look(parentOf(focus)) : this.app.back()), { icon: out ? 'up' : 'back', cls: 'round' + (out ? ' soft' : ''), title: out ? 'Back out' : 'Back', id: 'back' }),
        h('div.title', h('b', title), h('span', trail)),
        button(null, () => this.undo(), { icon: 'undo', cls: 'round', title: 'Undo', id: 'undo', disabled: !this.past.length }),
        button(null, () => this.show('menu'), { icon: 'menu', cls: 'round', title: 'Menu', id: 'menu' })),
      h('div.stocks',
        this.meter('Vessel', fmt(w.left), w.left / w.stock, over ? 'bad' : '', `${w.left} of ${w.stock} vessel left`),
        w.day > 0 && this.meter('Heart', `${fmt(net.pumped)} of ${w.heart}`, net.pumped / w.heart, net.pumped >= w.heart ? 'tight' : 'beat', `The heart pumps ${fmt(net.pumped)} of ${w.heart}`),
        w.day > 0 && button(h('b.num', String(w.energy)), () => this.show('evening'), { icon: 'nerve', cls: 'energy', title: `${w.energy} energy. Open growing`, id: 'grow' })));
    this.drawDock(over);
    this.drawOver();
    this.drawTags();
  }
  private meter(name: string, value: string, share: number, cls: string, label: string): HTMLElement {
    return h('div.meter', { class: cls, role: 'img', 'aria-label': label }, h('div', h('span', name), h('b.num', value)), h('div.track', h('i', { style: `width:${Math.max(0, Math.min(1, share)) * 100}%` })));
  }
  private card(head: string | null, text: string, ...more: (Node | false | null)[]): HTMLElement {
    return h('div.coach.tell', { 'aria-live': 'polite' }, h('div', head ? h('b', head) : null, h('p', text)), ...more);
  }
  private drawDock(over: boolean): void {
    const w = this.world;
    const { net } = w;
    const t = w.teaching;
    const line = net.lineOf(this.view.selected);
    if (line) return clear(this.dock, this.lineCard(line));
    if (this.view.picked) return clear(this.dock, this.card('Junction', 'Drag from here to add a branch. Hold it for a moment, then drag, to move it.', h('div.row', button('Remove', () => this.cut(), { icon: 'trash', cls: 'soft grow' }), button('Done', () => this.pick(null), { cls: 'soft grow' }))));
    if (this.asked) return clear(this.dock, this.placeCard(this.asked));
    const twin = w.focus !== 'body' && !t?.guide ? net.twin(w.focus) : null;
    const copy = twin && button(`Copy ${nameOf(twin)}`, () => {
      if (this.change(() => net.copy(twin, w.focus))) this.app.sound.place();
    }, { cls: 'soft grow', id: 'copy' });
    const help = !t?.guide && !this.help && button('Help me', () => { this.help = true; this.ui(); }, { icon: 'bulb', cls: 'soft grow', id: 'help' });
    const finish = w.day > 0 && button(`End the day  +${w.pay}`, () => this.finish(), { icon: 'nerve', cls: (w.fed && !over ? 'solid' : 'soft') + ' grow', id: 'end' });
    if (this.tip) {
      const tip = this.tip;
      return clear(this.dock, this.card(null, tip.text, (tip.grow || copy || (tip.out && !net.free)) ? h('div.row', copy, tip.out && button('Back out', () => this.look(parentOf(w.focus)), { icon: 'up', cls: 'soft grow', id: 'out' }), tip.grow && w.day > 0 && button('Grow', () => this.show('evening'), { icon: 'nerve', cls: 'soft grow' })) : null));
    }
    if (over) return clear(this.dock, this.card('Too much vessel in use', 'Make lines thinner where they are not full, or remove a detour.', h('div.row', help)));
    if (w.fed && t) return clear(this.dock, this.card(t.done[0], t.done[1], button(t.next, () => this.advance(), { cls: 'solid', id: 'next' })));
    if (t) return clear(this.dock, this.card(t.goal[0], t.goal[1], h('div.row', copy, help)));
    if (w.fed) return clear(this.dock, this.card('Everyone is fed', w.net.opened.size ? 'End the day, or keep improving your network.' : 'End the day to earn energy. With energy your network can grow.', h('div.row', finish)));
    const day = w.today!;
    if (w.focus !== 'body') {
      const s = net.sum(w.focus);
      return clear(this.dock, this.card(`${fmt(s.got)} of ${s.need}`, s.got < s.need ? 'Connect every ring in here, and make full lines thicker.' : 'This part gets all it needs.', h('div.row', copy, help)));
    }
    clear(this.dock, this.card(day.what, `${day.text} Feed everyone for the full reward.`, h('div.row', help, finish)));
  }
  private lineCard(l: Line): HTMLElement {
    const w = this.world;
    const f = Math.abs(w.net.flow.get(l.id) ?? 0);
    const full = w.net.jams.has(l.id);
    const text = full ? (l.size < w.max ? 'It cannot carry more. Press + to make it thicker.' : 'It is as thick as it gets. A second line beside it helps.')
      : f === 0 ? 'No blood goes through this line yet.' : l.size > 1 && w.net.loose(l) ? 'It can be thinner. That gives you vessel back.' : 'This thickness fits.';
    const nudge = full && w.teaching?.guide;
    return h('div.coach.tell',
      button(null, () => this.pick(null), { icon: 'close', cls: 'round shut', title: 'Close', id: 'shut' }),
      h('div', h('b', full ? `Full: carries ${fmt(f)}` : `Carries ${fmt(f)}, has room for ${CAP[l.size]}`), h('p', text)),
      h('div.row',
        button(null, () => this.resize(-1), { icon: 'minus', cls: 'soft step', title: 'Thinner', id: 'minus', disabled: l.size <= 1 }),
        h('div.sizes', { 'aria-label': `Size ${l.size} of ${w.max}`, role: 'img' }, ...Array.from({ length: w.max }, (_, i) => h('i', { class: i < l.size ? (full ? 'full' : 'on') : '', style: `height:${Math.round(8 + (i * 26) / (w.max - 1))}px` }))),
        button(null, () => this.resize(1), { icon: 'plus', cls: 'step ' + (full ? 'solid' : 'soft') + (nudge ? ' nudge' : ''), title: 'Thicker', id: 'plus', disabled: l.size >= w.max }),
        button(null, () => this.cut(), { icon: 'trash', cls: 'soft round', title: 'Remove this line', id: 'cut' })));
  }
  private placeCard(id: string): HTMLElement {
    const w = this.world;
    const p = place(id);
    const need = w.net.need(p);
    const why = w.net.short.get(id);
    const state = !why ? 'Gets all the blood it needs.' : why === 'none' ? 'No blood comes here yet. Draw a line to it.' : why === 'heart' ? 'The heart has no more to give.' : 'It is connected, but an orange line on the way is full.';
    const can = w.canOpen(id);
    const price = w.priceOf(id);
    const n = can ? zone(id).places.length : 0;
    return h('div.coach.tell',
      button(null, () => this.pick(null), { icon: 'close', cls: 'round shut', title: 'Close', id: 'shut' }),
      h('div', h('b', `${p.name}: ${fmt(w.net.got.get(id) ?? 0)} of ${need}`),
        h('p', can && !why ? `Go deeper: inside are ${n} places that each need a line. At rest they need ${w.growthOf(id) + p.need} instead of ${p.need}. They earn more energy every day and bring ${w.giftOf(id)} vessel.` : state)),
      can && !why ? button(price > w.energy ? `Needs ${price} energy, you have ${w.energy}` : `Open for ${price} energy`, () => {
        if (!w.openUp(id)) return;
        this.past = [];
        this.app.sound.go();
        this.look(id);
      }, { icon: 'nerve', cls: price > w.energy ? 'soft' : 'solid', id: 'open', disabled: price > w.energy }) : null);
  }
  private advance(): void {
    this.world.advance();
    this.past = [];
    this.help = false;
    this.app.sound.phase();
    this.ui();
    this.measure();
    this.view.look(this.world.focus);
    this.save();
  }
  finish(): void {
    this.paid = this.world.endDay();
    this.past = [];
    this.help = false;
    this.world.focus = 'body';
    this.view.selected = this.view.picked = null;
    this.asked = null;
    if (this.world.fed) this.app.sound.win(3);
    else this.app.sound.phase();
    this.view.look('body');
    this.show('evening');
    this.save();
  }

  private drawOver(): void {
    const w = this.world;
    if (this.sheet === 'none') return this.over.replaceChildren();
    if (this.sheet === 'menu') {
      const go = (name: string, sub: string, lesson: number): HTMLElement => button(h('span', name, h('small', sub)), () => this.jump(lesson), { cls: 'soft entry' });
      const sure = w.day > 1 || w.net.opened.size > 0;
      clear(this.over, h('div.over', { onclick: (e: MouseEvent) => e.target === e.currentTarget && this.show('none') }, h('div.sheet',
        h('div.head', h('div', h('h2', 'Start again from')), button(null, () => this.show('none'), { icon: 'close', cls: 'round soft', title: 'Close' })),
        sure && h('p.mute', `This replaces your body of day ${w.day}.`),
        go('One leg', 'Learn to draw, branch and thicken', 0), go('The whole body', 'Starts with a finished leg', 1), go('The first week', 'Starts with a finished body', LESSONS.length),
        button('To the title screen', () => this.app.back(), { cls: 'quiet' }))));
      return;
    }
    const next = w.tomorrow;
    const weak = next.need > w.heart;
    clear(this.over, h('div.over', h('div.sheet.evening',
      h('div.head', h('div', h('h2', w.evening ? `${w.today!.name} is done` : 'Grow'), w.evening && this.paid > 0 && h('p.mute', w.fed ? `Everyone was fed. You earned ${this.paid} energy.` : `Not everyone was fed. You earned ${this.paid} energy.`)), h('div.purse', icon('nerve'), h('b.num', String(w.energy)))),
      ...w.offers().map((o) => h('div.offer', h('div', h('b', o.name), h('span', o.text)), button(h('b.num', String(o.price)), () => {
        if (!w.buy(o.id)) return;
        this.app.sound.place();
        this.done();
      }, { icon: 'nerve', cls: o.price > w.energy ? 'soft' : 'solid', disabled: o.price > w.energy, title: `${o.name} for ${o.price} energy`, id: 'buy-' + o.id }))),
      h('div.offer.deep', h('div', h('b', 'Go deeper'), h('span', 'Tap a fed ring inside a part to open it, and build a network in there.'))),
      w.evening && h('div.ahead', { class: weak ? 'weak' : '' }, h('b', `${next.day.name}: ${next.day.what[0]!.toLowerCase()}${next.day.what.slice(1)}`), h('span', `${next.day.text} The heart must pump ${next.need}, yours can do ${w.heart}.`)),
      w.evening ? button(`Start ${next.day.name}`, () => {
        if (this.app.update.ready) {
          // a new version is waiting, and nothing is going on right now
          w.startDay();
          this.save();
          this.app.store.flush();
          return this.app.update.restart('world');
        }
        w.startDay();
        this.app.sound.go();
        this.show('none');
        this.done();
        this.view.look('body');
      }, { cls: 'solid start', id: 'morning' }) : button('Back to the network', () => this.show('none'), { cls: 'solid start', id: 'morning' }))));
  }
  jump(lesson: number): void {
    this.world.jump(lesson);
    this.past = [];
    this.help = false;
    this.asked = null;
    this.view.selected = this.view.picked = null;
    this.sheet = 'none';
    this.ui();
    this.measure();
    this.view.look(this.world.focus);
    this.save();
  }

  // ---------------------------------------------------------------- numbers beside the rings

  private drawTags(): void {
    const { net, focus } = this.world;
    const ids = focus === 'body' ? net.parts : zone(focus).places.map((p) => p.id);
    this.tags = ids.map((id) => {
      const s = net.sum(id);
      const open = net.opened.has(id);
      const ok = net.ok(id);
      const name = depthOf(id) === 1 ? zone(id).name : place(id).name;
      const cls = ok ? '' : net.linked.has(id) ? 'tight' : 'dry';
      const num = h('span', `${fmt(s.got)}/${s.need}`);
      // an opened organ shows its network in the middle, so its number moves below
      return { id, open, at: spotOf(id), below: open, el: h('div.tag.place', { class: cls + (open ? ' open' : '') }, open ? h('small', name) : num, open ? num : h('small', name)) };
    });
    this.labels.replaceChildren(...this.tags.map((t) => t.el));
    if (focus === 'body' && !net.free && !net.lines.some((l) => l.zone === 'body')) {
      const el = h('div.tag.place.note', h('small', 'Heart'));
      this.tags.push({ id: 'heart', open: false, at: [HEART[0], HEART[1] - 14], below: false, el });
      this.labels.appendChild(el);
    }
    this.place();
  }
  private place(): void {
    const shown = this.view.settled ? '1' : '0';
    for (const t of this.tags) {
      const [x, y] = this.view.toScreen(t.at);
      t.el.style.transform = `translate(-50%, 0) translate(${x.toFixed(1)}px, ${(t.open ? y + RING + 10 : y - 7).toFixed(1)}px)`;
      t.el.style.opacity = shown;
    }
  }
  /** The next two are for the touch test. */
  placesOf(z: string): string[] {
    return zone(z).places.map((p) => p.id);
  }
  grip(l: Line): Pt {
    return grip(l, this.world);
  }
}
