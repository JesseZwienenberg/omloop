import type { OrganPlace } from '../content/anatomy';
import { anatomy } from '../content/anatomy';
import { LESSONS, LOOSE } from '../content/lessons';
import { LEVELS } from '../content/levels';
import { FAIL, GROUP_NAME } from '../content/texts';
import { decodeDesign, encodeDesign } from '../game/codec';
import { isRandom, phaseViews, taskFor, type Challenge, type PhaseView } from '../game/challenge';
import { asleep, loose, stepOf, type Aim as Pointer, type Lesson, type Situation, type Step } from '../game/coach';
import { discover } from '../game/codex';
import { evaluate } from '../sim/evaluate';
import { Editor, link, type Snap as Grip } from '../game/editor';
import { AIMS, AIM_NAME, medal, type Aim } from '../game/medals';
import { type Attempt, type LevelSave } from '../game/save';
import { gradient, state } from '../render/palette';
import type { Lens } from '../render/scene';
import { effortOf } from '../sim/physio';
import { bottlenecks, condOf, connected, diagnose, type Diagnosis } from '../sim/diagnose';
import { cloneDesign, compile, emptyDesign, type Design } from '../sim/design';
import { resultOf, type Result, type Task } from '../sim/evaluate';
import { dist, type Pt } from '../sim/geom';

import type { Net } from '../sim/net';
import { DT, Run } from '../sim/run';
import { condFor, steady, type Cond } from '../sim/steady';
import type { Snap } from '../sim/types';
import type { App, Screen } from './app';
import { add, button, clear, clock, h, icon } from './dom';
import { gestures } from './gestures';
import { pareto, show, Timeline } from './plot';
import { rulesPanel, valvePanel } from './panels';
import { head, pip, sizer, toggle } from './widgets';
import { cap, concrete, sentence, vesselName } from './words';

type Mode = 'edit' | 'run' | 'result' | 'replay';
const LENSES: [Lens, string, 'flow' | 'pressure' | 'oxygen' | 'heat'][] = [['flow', 'Flow', 'flow'], ['pressure', 'Pressure', 'pressure'], ['oxygen', 'Oxygen', 'oxygen'], ['heat', 'Heat', 'heat']];

/** Build, run, understand, improve. One screen for every mode of the game. */
export class Play implements Screen {
  readonly el: HTMLElement;
  private readonly labels = h('div', { id: 'labels' });
  private readonly top = h('div.hud');
  private readonly base = h('div');
  private readonly task: Task;
  private readonly places: OrganPlace[];
  private readonly editor: Editor;
  private readonly slot: LevelSave;
  private readonly views: PhaseView[];
  private view: PhaseView;
  private net!: Net;
  private cond!: Cond;
  private snap!: Snap;
  private mode: Mode = 'edit';
  private diag: Diagnosis | null = null;
  private diagTimer = 0;
  /** 0 closed, 1 why, 2.. hints. */
  private told = 0;
  private hints = 0;
  private intro: boolean;
  private sheet: (() => void) | null = null;
  private proposal: ReturnType<Editor['proposeReturn']> = null;
  private lens: Lens = 'flow';
  private run: Run | null = null;
  private acc = 0;
  private paused = false;
  private speed: number;
  private hud = 0;
  private logAt = 0;
  private ending = 0;
  private seed = 1;
  private lastRun: { run: Run; result: Result; attempt: Attempt | null; before: Partial<Record<Aim, number>>; diag: Diagnosis; frame: number; net: Net } | null = null;
  private ghost: Attempt | null = null;
  private timeline: Timeline | null = null;
  private readonly undoGestures: () => void;
  private readonly keys: (e: KeyboardEvent) => void;
  private readonly onResize: () => void;
  private readonly tags: { el: HTMLElement; num: Text; small: HTMLElement; last: string }[] = [];
  private notes: { el: HTMLElement; at: Pt }[] = [];
  /** Step-by-step help, until the level is done once. */
  private lesson: Lesson | null = null;
  private readonly read = new Set<string>();
  /** The result shows the finish time only. */
  private brief = false;
  private forecast: Situation['forecast'] = null;
  /** What went wrong with the last line, shown on the lesson card until the next one. */
  private slip = '';
  /** The player's own network while a lesson shows another one. */
  private kept: Design | null = null;
  /** The vessel whose size sheet is open, and whether the lesson asked for it. */
  private sizing: { id: string; asked: boolean; sat: number[]; time: number | null } | null = null;

  constructor(private readonly app: App, readonly c: Challenge) {
    const { scene, store } = app;
    this.task = taskFor(c);
    const an = anatomy(c.level.sport);
    this.places = c.level.organs.map((id) => an.organs[id]!);
    this.slot = store.level(c.key);
    this.views = phaseViews(this.task.ev);
    this.view = this.views.reduce((a, b) => (b.hard > a.hard ? b : a));
    this.editor = new Editor(this.task.ports);
    this.editor.load(this.slot.slots[this.slot.slot] ?? emptyDesign());
    this.editor.design.rules.length = Math.min(this.editor.design.rules.length, this.task.slots);
    this.lesson = this.lessonNow();
    const carry = this.lesson?.carry;
    if (carry && !this.slot.tries && !this.slot.slots.some(Boolean)) {
      const from = store.data.levels[carry];
      const d = from?.slots[from.slot];
      if (d) this.editor.load({ ...cloneDesign(d), rules: [], plan: {} });
    }
    this.intro = !this.slot.seen && !this.lesson;
    this.speed = store.data.settings.speed;
    const timed = this.slot.attempts.filter((a) => a.trace && a.trained === c.perks.length > 0);
    this.ghost = timed.length ? timed.reduce((a, b) => (b.time < a.time ? b : a)) : null;

    scene.running = false;
    scene.dim = 1;
    scene.bare = false;
    scene.spot = scene.selected = scene.selectedNode = null;
    scene.setAthlete(c.level.sport, c.level.organs);
    this.el = h('div.screen.pass', { style: 'padding:0' }, this.labels, this.top, this.base);
    this.base.style.cssText = 'margin-top:auto;display:flex;flex-direction:column;position:relative;z-index:2';
    this.top.style.cssText = 'position:relative;z-index:2';
    for (const p of this.places) {
      const num = document.createTextNode('');
      const small = h('small');
      const el = h('div.tag', icon('warn'), h('span', num), small);
      el.dataset.organ = p.id;
      this.labels.appendChild(el);
      this.tags.push({ el, num, small, last: '' });
    }
    this.undoGestures = gestures(document.getElementById('stage')!, scene, {
      start: (x, y) => this.strokeStart(x, y), move: (x, y) => this.strokeMove(x, y), end: (x, y) => this.strokeEnd(x, y),
      cancel: () => this.strokeCancel(), tap: (x, y) => this.tap(x, y), hold: (x, y) => this.hold(x, y),
    });
    this.keys = (e) => this.key(e);
    addEventListener('keydown', this.keys);
    this.onResize = () => {
      scene.resize();
      this.layout(true);
      this.timeline?.draw();
    };
    addEventListener('resize', this.onResize);
    scene.onFrame = (dt) => this.frame(dt);
    scene.onBeat = () => {
      const s = scene.snap;
      if (s && (this.mode === 'run' ? !this.paused : true)) app.sound.beat(s.hr, s.pa, this.mode === 'run' ? 0.35 + 0.65 * scene.effort : 0.05);
    };
    this.compile();
    scene.settle();
    this.drawTop();
    this.drawDock();
    requestAnimationFrame(() => this.layout(false));
  }

  leave(): void {
    const { scene } = this.app;
    this.persist();
    clearTimeout(this.diagTimer);
    this.undoGestures();
    removeEventListener('keydown', this.keys);
    removeEventListener('resize', this.onResize);
    scene.onFrame = scene.onBeat = null;
    scene.stroke = null;
    scene.asleep = new Set();
    scene.setGhost(null);
    scene.rules = [];
    scene.running = false;
    scene.spot = scene.selected = scene.selectedNode = null;
    scene.beckon.clear();
  }
  back(): boolean {
    if (this.sheet) {
      this.sheet();
      return true;
    }
    if (this.mode === 'run') {
      this.stopRun();
      return true;
    }
    if (this.mode === 'replay') {
      this.openResult();
      return true;
    }
    if (this.mode === 'result' && !this.c.oneShot) {
      this.toEdit(null);
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- state

  private get design(): Design {
    return this.editor.design;
  }
  private get long(): boolean {
    return this.task.organs.some((o) => o.kind === 'skin');
  }
  private persist(): void {
    if (this.kept) return;
    this.slot.slots[this.slot.slot] = this.design.vessels.length || this.design.rules.length ? cloneDesign(this.design) : null;
    this.app.store.save();
  }

  /** Rebuild the network after any change and show its steady state for the chosen phase. */
  private compile(save = true): void {
    const { scene } = this.app;
    this.net = compile(this.design, this.task.ports, this.task.organs, this.task.body);
    scene.setDesign(this.design, this.task.ports);
    scene.nodeIndex = this.net.index;
    scene.rules = this.design.rules;
    scene.ruleOn = [];
    this.solve();
    this.beckon();
    if (save) this.persist();
  }
  private solve(): void {
    const v = this.view;
    this.cond = condFor(this.net, v.int, this.design.plan[v.id], {
      need: v.need, weight: v.weight, ...(v.skinTemp !== undefined ? { skinTemp: v.skinTemp, core: v.skinTemp < 29 ? 37 : 38.2 } : {}),
    });
    this.snap = steady(this.net, this.cond);
    const { scene } = this.app;
    scene.snap = this.snap;
    scene.effort = 0.25 + 0.5 * effortOf(v.int);
    this.drawBlood(this.snap);
    clearTimeout(this.diagTimer);
    this.diagTimer = window.setTimeout(() => this.rediagnose(), 90);
    this.app.sound.mood(0.12, 0, this.snap.q * 0.5);
  }
  private rediagnose(): void {
    if (this.mode !== 'edit') return;
    const ranked = bottlenecks(this.net, this.cond, this.valves, this.long);
    this.diag = diagnose(this.net, this.cond, this.valves, this.long, ranked);
    if (this.lesson) {
      const r = this.net.closed ? evaluate(this.task, this.design, this.c.seed(this.slot.tries + 1)) : null;
      this.forecast = r && { completed: r.completed, time: r.time };
      this.point();
    }
    if (this.told) this.point();
    this.drawSay();
    if (!this.sheet) this.layout(true);
  }
  private get valves(): Task['valves'] {
    return this.task.valves;
  }

  /** Show a beginner where to go next, by light instead of text. */
  private beckon(): void {
    const b = this.app.scene.beckon;
    b.clear();
    const { scene } = this.app;
    scene.setGhost(null);
    if (this.mode !== 'edit') return;
    if (this.proposal) {
      scene.setGhost(this.proposal.line);
      return;
    }
    if (this.lesson) {
      this.point();
      return;
    }
    const reach = connected(this.net);
    const n = this.places.findIndex((_, i) => !reach.in[i]);
    const half = this.places.findIndex((_, i) => reach.in[i] && !reach.out[i]);
    if (half >= 0) b.add(this.places[half]!.id + '.o');
    else if (!this.design.vessels.length || (this.c.level.n <= 4 && this.c.mode === 'campaign' && n >= 0)) b.add('A');
  }

  // ---------------------------------------------------------------- drawing

  private stroke: { from: Grip; pts: Pt[]; travelled: number; end: Grip | null } | null = null;
  private drag: { node?: string; vessel?: string; base?: Pt[]; grip?: number; from: Pt } | null = null;

  private reach(): number {
    return Math.min(11, Math.max(4, 31 / this.app.scene.cam.s));
  }
  private strokeStart(x: number, y: number): boolean {
    if (this.mode !== 'edit') return false;
    this.endDemo();
    const { scene, sound } = this.app;
    const p = scene.toWorld(x, y);
    const node = scene.selectedNode;
    if (node && this.design.nodes[node] && Math.hypot(this.design.nodes[node]![0] - p[0], this.design.nodes[node]![1] - p[1]) < this.reach()) {
      this.editor.mark();
      this.drag = { node, from: p };
      return true;
    }
    const from = this.editor.snapStart(p, this.reach());
    const aim = this.lesson ? this.pointer() : {};
    if (!from && (aim.trace || aim.wayBack)) {
      // a finger that misses should not push the body away while a line is asked for
      this.slip = 'Start where the glowing line begins, and keep your finger down.';
      sound.drop();
      this.drawSay();
      return true;
    }
    if (!from) {
      if (!this.design.vessels.length) this.app.toast('Start on the glowing dot at the heart.');
      return false;
    }
    if (this.sheet) this.sheet();
    if (this.proposal) this.acceptReturn(from.type === 'port' && from.name === (this.proposal.from as { name: string }).name);
    this.told = 0;
    scene.spot = null;
    this.stroke = { from, pts: [from.at], travelled: 0, end: null };
    scene.stroke = { pts: [from.at], kind: from.type !== 'port' ? from.kind : from.name === 'A' ? 'a' : from.name === 'V' || from.name.endsWith('.o') ? 'v' : null, target: from.at, valid: false };
    this.slip = '';
    // in a lesson the line to follow stays while it is being followed
    if (!this.lesson) {
      scene.setGhost(null);
      scene.beckon.clear();
    }
    sound.start();
    sound.snap();
    return true;
  }
  private strokeMove(x: number, y: number): void {
    const { scene, sound } = this.app;
    const p = scene.toWorld(x, y);
    if (this.drag) {
      this.dragMove(p);
      return;
    }
    const s = this.stroke;
    if (!s) return;
    const last = s.pts[s.pts.length - 1]!;
    const d = Math.hypot(p[0] - last[0], p[1] - last[1]);
    if (d > 0.9) {
      // light smoothing: fingers shake, vessels do not
      const k = Math.min(1, 0.55 + d * 0.06);
      const q: Pt = [last[0] + (p[0] - last[0]) * k, last[1] + (p[1] - last[1]) * k];
      s.pts.push(q);
      s.travelled += d * k;
    }
    const end = s.travelled > 6 ? this.editor.snapEnd(s.from, p, this.reach(), s.travelled) : null;
    const before = s.end;
    s.end = end;
    if (end && (!before || before.type !== end.type || (end.type === 'vessel' ? (before as typeof end).id !== end.id : (before as { name: string }).name !== end.name))) sound.snap();
    const l = end ? link(s.from, end) : null;
    const kind = l && 'kind' in l ? l.kind : scene.stroke?.kind ?? null;
    const pts = end ? this.trimTo(this.trimFrom(s.pts), end.at) : [...this.trimFrom(s.pts), p];
    scene.stroke = { pts, kind, target: end?.at ?? null, valid: !!end };
  }
  /** A finger rarely lands exactly on a port. Leave it straight towards where the stroke goes, without a hook. */
  private trimFrom(pts: Pt[]): Pt[] {
    const out = pts.findIndex((p) => dist(p, pts[0]!) > this.reach());
    return out > 1 ? [pts[0]!, ...pts.slice(out)] : pts;
  }
  /** Let the last bit of the line glide into the target instead of overshooting it. */
  private trimTo(pts: Pt[], at: Pt): Pt[] {
    const r = Math.min(5, this.reach() * 0.7);
    let n = pts.length;
    while (n > 1 && Math.hypot(pts[n - 1]![0] - at[0], pts[n - 1]![1] - at[1]) < r) n--;
    return [...pts.slice(0, n), at];
  }
  private strokeEnd(x: number, y: number): void {
    const { scene, sound } = this.app;
    if (this.drag) {
      this.drag = null;
      if (!this.sheet) scene.selected = scene.selectedNode = null;
      this.compile();
      if (!this.sheet) this.drawDock();
      return;
    }
    const s = this.stroke;
    this.stroke = null;
    scene.stroke = null;
    if (!s) return;
    const p = scene.toWorld(x, y);
    const end = s.end ?? this.editor.snapEnd(s.from, p, this.reach() * 1.25, s.travelled);
    if (!end || s.travelled < 6) {
      const why = this.editor.whyNot(s.from, p, this.reach());
      sound.drop();
      if (this.lesson) this.slip = why || 'Not there yet. Follow the glowing line to the dot at its end, and let go there.';
      else if (s.travelled > 10) this.app.toast(why || 'Let go on a dot, or on a vessel of the same colour.');
      this.beckon();
      this.drawSay();
      return;
    }
    const v = this.editor.add(s.from, end, this.trimTo(this.trimFrom(s.pts), end.at));
    if (!v) return;
    sound.place();
    if (this.app.store.data.settings.autoReturn && !this.lesson?.byHand && v.kind === 'a') {
      const organ = [v.b, v.a].find((n) => n.endsWith('.i'))?.slice(0, -2);
      this.proposal = organ ? this.editor.proposeReturn(organ) : null;
    }
    this.compile();
    this.dismissIntro();
    this.drawDock();
  }
  private strokeCancel(): void {
    this.stroke = null;
    this.app.scene.stroke = null;
    if (this.drag) {
      this.drag = null;
      this.compile();
    } else this.beckon();
  }

  private acceptReturn(discard = false): void {
    const p = this.proposal;
    this.proposal = null;
    if (p && !discard) {
      // one undo step takes back the vein, a second one the artery
      if (this.editor.add(p.from, p.to, p.pts, p.size)) this.app.sound.place();
    }
    this.compile();
    this.drawDock();
  }

  private hold(x: number, y: number): boolean {
    if (this.mode !== 'edit') return false;
    this.endDemo();
    const { scene, sound } = this.app;
    const p = scene.toWorld(x, y);
    const g = this.editor.snapStart(p, this.reach() * 0.9);
    if (!g || g.type === 'port') return false;
    if (this.sheet) this.sheet();
    this.editor.mark();
    if (g.type === 'node') {
      this.drag = { node: g.name, from: p };
      scene.selectedNode = g.name;
      scene.selected = null;
    } else {
      const v = this.design.vessels.find((q) => q.id === g.id)!;
      this.drag = { vessel: g.id, base: this.editor.curveOf(v), grip: g.s, from: p };
      scene.selected = g.id;
    }
    sound.snap();
    sound.buzz(18);
    return true;
  }
  private dragMove(p: Pt): void {
    const d = this.drag!;
    const q: Pt = [Math.min(62, Math.max(-62, p[0])), Math.min(182, Math.max(-28, p[1]))];
    if (d.node) this.editor.moveNode(d.node, q);
    else {
      const v = this.design.vessels.find((x) => x.id === d.vessel);
      if (v) this.editor.bend(v, d.base!, d.grip!, [p[0] - d.from[0], p[1] - d.from[1]]);
    }
    this.compile(false);
  }

  private tap(x: number, y: number): void {
    const { scene, sound } = this.app;
    const p = scene.toWorld(x, y);
    if (this.mode !== 'edit') {
      const i = this.places.findIndex((o) => Math.hypot(o.c[0] - p[0], o.c[1] - p[1]) < o.r + 3);
      if (i >= 0) this.inspect(i);
      return;
    }
    this.endDemo();
    const organ = this.places.findIndex((o) => !scene.asleep.has(o.id) && Math.hypot(o.c[0] - p[0], o.c[1] - p[1]) < o.r * 0.75);
    const g = organ >= 0 ? null : this.editor.snapTap(p, this.reach());
    if (this.sheet) this.sheet();
    if (g && g.type !== 'port') {
      sound.tap();
      if (g.type === 'node') this.openNode(g.name);
      else this.openVessel(g.id);
    } else if (organ >= 0) {
      sound.tap();
      this.inspect(organ);
    } else if (g?.type === 'port') this.app.toast(g.name === 'A' ? 'Blood leaves here. Drag to draw an artery.' : g.name === 'V' ? 'All blood comes back here.' : g.name.endsWith('.i') ? 'Blood goes in here.' : 'Blood comes out here. Drag to draw the way back.');
  }

  // ---------------------------------------------------------------- sheets

  private open(el: HTMLElement, onClose?: () => void): void {
    this.sheet = null;
    clear(this.base, el);
    this.sheet = () => {
      this.sheet = null;
      onClose?.();
      if (this.mode === 'edit') this.drawDock();
      else if (this.mode === 'run') this.drawRunDock();
    };
  }
  private over(el: HTMLElement): () => void {
    const wrap = h('div.over', { onclick: (e: Event) => e.target === wrap && close() }, el);
    const before = this.sheet;
    const close = (): void => {
      wrap.remove();
      this.sheet = before;
    };
    this.el.appendChild(wrap);
    this.sheet = close;
    return close;
  }

  private openVessel(id: string): void {
    const { scene, sound } = this.app;
    const at = (): number => this.design.vessels.findIndex((v) => v.id === id);
    if (at() < 0) return;
    this.sizing = { id, asked: this.lesson ? this.pointer().spot === id : false, sat: this.snap.organs.map((o) => o.sat), time: this.forecast?.time ?? null };
    scene.selected = id;
    scene.selectedNode = null;
    scene.spot = null;
    this.told = 0;
    const facts = h('div.facts');
    const name = h('p.mute.small');
    const paint = (): void => {
      const i = at();
      const loss = Math.abs(this.snap.np[this.net.vFrom[i]!]! - this.snap.np[this.net.vTo[i]!]!);
      const fact = (label: string, v: string, unit: string): HTMLElement => h('div', h('span', label), h('b', v, ' ', h('small', unit)));
      clear(facts, fact('Flow', Math.abs(this.snap.flow[i]!).toFixed(1), 'L/min'), fact('Pressure loss', loss.toFixed(0), 'mmHg'), fact('Holds', (this.net.vVol[i]! * 1000).toFixed(0), 'mL'));
    };
    const v = this.design.vessels[at()]!;
    name.textContent = cap(vesselName(this.design, at(), this.places, this.net));
    let marked = false;
    const s = sizer(v.size, (n) => {
      if (!marked) this.editor.mark();
      marked = true;
      this.editor.resize(id, n);
      this.editor.lastSize = n;
      sound.size(n);
      this.compile(false);
      paint();
    }, () => {
      marked = false;
      this.persist();
    });
    paint();
    this.open(h('div.sheet', { id: 'vessel' }, this.lesson ? this.sayEl : null,
      h('div.head', h('div', h('h2', v.kind === 'a' ? 'Artery' : 'Vein'), name),
        this.sizing.asked ? null : button('Delete', () => {
          this.editor.remove(id);
          sound.drop();
          this.sheet?.();
          this.compile();
        }, { icon: 'trash', cls: 'soft', id: 'delete' }),
        button(null, () => this.sheet?.(), { icon: 'check', cls: 'round solid', title: 'Done', id: 'done' })),
      s.el, this.lesson?.hide.facts ? null : facts), () => {
      scene.selected = null;
      this.sizing = null;
      this.persist();
      this.beckon();
    });
    if (this.lesson) this.drawSay();
  }
  private openNode(name: string): void {
    const { scene } = this.app;
    scene.selectedNode = name;
    scene.selected = null;
    this.open(h('div.sheet', h('div.head', h('div', h('h2', 'Junction'), h('p.mute.small', 'Drag it to move the vessels attached to it.')), button(null, () => this.sheet?.(), { icon: 'check', cls: 'round solid', title: 'Done' }))), () => {
      scene.selectedNode = null;
    });
  }

  private inspect(i: number): void {
    const p = this.places[i]!;
    const s = this.app.scene.snap;
    if (!s) return;
    const o = s.organs[i]!;
    const fact = (label: string, v: string, unit: string): HTMLElement => h('div', h('span', label), h('b', v, ' ', h('small', unit)));
    const skin = p.kind === 'skin';
    const facts = h('div.facts',
      fact('Blood flow', o.flow.toFixed(1), 'L/min'),
      skin ? fact('Heat removed', s.heatOut.toFixed(0), 'kJ/min') : fact('Oxygen used', (o.uptake * 1000).toFixed(0), 'mL/min'),
      skin ? fact('Heat made', s.heatIn.toFixed(0), 'kJ/min') : fact('Oxygen needed', (o.need * 1000).toFixed(0), 'mL/min'),
      fact('Arrives', ((o.o2in / this.task.body.o2) * 100).toFixed(0), '% fresh'), fact('Open', (o.open * 100).toFixed(0), '%'), fact('Lactate', o.lac.toFixed(1), 'mmol/L'));
    const el = h('div.sheet', h('div.head', h('div', h('h2', p.short), h('p.mute.small', skin ? `${pct(o.sat)} of the ${s.heatIn < s.heatOut ? 'heat stays in' : 'heat is removed'}` : `${pct(o.sat)} of its need is met`)), button(null, () => this.sheet?.(), { icon: 'close', cls: 'round soft', title: 'Close' })), facts);
    this.open(el);
  }

  // ---------------------------------------------------------------- top and dock

  private subtitle(): string {
    const l = this.c.level;
    const g = l.goals.map((x) => ` · ${GROUP_NAME[x.organ as 'gut'] ?? 'Goal'} ${Math.round(x.min * 100)}%`).join('');
    return `Finish within ${clock(l.limit)}${g}${this.c.maxVol ? ` · ${Math.round(this.c.maxVol)} mL of vessels` : ''}`;
  }
  private bloodEl = h('div.blood');
  private drawTop(): void {
    const { sound } = this.app;
    if (this.mode === 'run') return;
    clear(this.top, h('div.row',
      button(null, () => this.app.back(), { icon: 'back', cls: 'round', title: 'Back', id: 'back' }),
      h('div.title', h('b', this.c.title), h('span', this.subtitle())),
      this.mode === 'edit' ? button(null, () => { sound.tap(); this.menu(); }, { icon: 'menu', cls: 'round', title: 'More', id: 'more' }) : null),
    this.lesson?.hide.blood || (this.brief && this.mode !== 'edit') ? null : this.bloodEl);
    this.drawBlood(this.snap);
  }
  private drawBlood(s: Snap): void {
    const b = this.task.body;
    const l = (x: number): string => x.toFixed(1);
    const w = (x: number): string => `width:${(Math.max(0, x) / Math.max(b.blood, b.fixed + s.vesselVolume + s.bedVolume)) * 100}%`;
    const low = s.free < 0.25;
    const over = this.c.maxVol && s.vesselVolume * 1000 > this.c.maxVol + 0.5;
    clear(this.bloodEl,
      h('div.tube', { role: 'img', 'aria-label': `Blood: body ${l(b.fixed)}, vessels ${l(s.vesselVolume)}, organs ${l(s.bedVolume)}, left for pressure ${l(s.free)} litres` },
        h('i.fixed', { style: w(b.fixed) }), h('i.ves', { style: w(s.vesselVolume) }), h('i.beds', { style: w(s.bedVolume) }), h('i.free', { class: low ? 'low' : '', style: w(s.free) })),
      this.c.maxVol ? h('div.cap', h('i', { style: `left:${((b.fixed + this.c.maxVol / 1000) / b.blood) * 100}%` })) : null,
      h('div.key',
        h('span', h('i.fixed'), 'Body ', h('em', l(b.fixed))),
        h('span', { style: over ? 'color:var(--gold)' : '' }, h('i.ves'), 'Vessels ', h('em', s.vesselVolume.toFixed(2))), h('span', h('i.beds'), 'Organs ', h('em', s.bedVolume.toFixed(2))),
        h('span', h('i.free'), 'Pressure ', h('em', s.free.toFixed(2)))));
  }

  private readonly sayEl = h('div');
  private lensBar(): HTMLElement {
    const { scene, sound } = this.app;
    return h('div.lenses', { role: 'group', 'aria-label': 'Lens' }, ...LENSES.map(([id, name, ic]) => {
      const b = button(name, () => {
        this.lens = scene.lens = id;
        sound.tap();
        this.mode === 'run' ? this.drawRunDock() : this.mode === 'edit' ? this.drawDock() : b.parentElement!.replaceWith(this.lensBar());
      }, { icon: ic, cls: this.lens === id ? 'on' : '', id: 'lens-' + id });
      b.setAttribute('aria-pressed', String(this.lens === id));
      return b;
    }));
  }
  private legend(): HTMLElement | null {
    const t: Record<Lens, [string, string] | null> = { flow: null, pressure: ['Pressure at the inlet  0', '150 mmHg'], oxygen: ['Oxygen on arrival  spent', 'fresh'], heat: ['Heat in kJ/min  cool', 'hot'] };
    const x = t[this.lens];
    return x ? h('div.legend', h('span', x[0]), h('i', { style: `background:${gradient(this.lens)}` }), h('span', x[1])) : null;
  }

  private drawDock(): void {
    if (this.mode !== 'edit') return;
    const { sound } = this.app;
    this.app.scene.lens = this.lens;
    if (this.proposal) {
      clear(this.base, h('div.dock',
        h('div.say', h('span', this.lesson ? 'Blood also has to get back to the heart. Take the dotted way?' : 'A way back to the heart?')),
        h('div.row', button('No, I draw it', () => { sound.drop(); this.proposal = null; this.compile(); this.drawDock(); }, { cls: 'tool soft', id: 'return-no' }), button('Yes', () => this.acceptReturn(), { icon: 'check', cls: 'start solid', id: 'return-yes' }))));
      this.layout(true);
      return;
    }
    const bare = this.lesson?.hide.lenses || !this.taught('views');
    const chips = this.views.length > 1 && this.taught('parts')
      ? h('div.chips', { id: 'phases' }, ...this.views.map((v) => button(v.name, () => { this.view = v; sound.tap(); this.solve(); this.drawDock(); }, { cls: v === this.view ? 'on' : '' }))) : null;
    const undo = button(null, () => this.step('undo'), { icon: 'undo', cls: 'round soft', title: 'Undo', id: 'undo', disabled: !this.editor.canUndo });
    clear(this.base, h('div.dock', this.sayEl, chips, this.legend(),
      bare ? null : h('div.row', this.lensBar(), undo,
        button(null, () => this.step('redo'), { icon: 'redo', cls: 'round soft', title: 'Redo', id: 'redo', disabled: !this.editor.canRedo })),
      h('div.row', bare ? undo : null,
        this.valves.length ? button('Valves', () => { sound.tap(); this.openValves(); }, { icon: 'valve', cls: 'tool soft', id: 'valves' }) : null,
        this.task.slots ? button(`Reflexes${this.design.rules.length ? ` ${this.design.rules.length}` : ''}`, () => { sound.tap(); this.openRules(); }, { icon: 'nerve', cls: 'tool soft', id: 'reflexes' }) : null,
        button('Start', () => this.startRun(), { icon: 'play', cls: 'start solid', id: 'start' }))));
    this.drawSay();
    const on = this.base.querySelector('.chips .on');
    if (on) (on.parentElement as HTMLElement).scrollLeft = (on as HTMLElement).offsetLeft - 60;
    this.layout(true);
  }
  private step(k: 'undo' | 'redo'): void {
    this.endDemo();
    this.slip = '';
    if (!(k === 'undo' ? this.editor.undo() : this.editor.redo())) return;
    this.app.sound.tap();
    this.proposal = null;
    this.compile();
    this.drawDock();
  }

  /** One line that says how things stand, and answers "why" when asked. */
  private drawSay(): void {
    const { sound } = this.app;
    if (this.mode !== 'edit') return;
    if (this.lesson) {
      this.drawCoach(this.lesson);
      return;
    }
    if (this.intro) {
      clear(this.sayEl, h('div.say', { id: 'say' }, h('span', this.c.level.intro), this.c.level.n > 1 || this.c.mode !== 'campaign' ? button('Got it', () => { sound.tap(); this.dismissIntro(); this.drawSay(); }, { cls: 'soft' }) : null));
      return;
    }
    const g = this.diag;
    if (!this.design.vessels.length || !g) {
      clear(this.sayEl);
      return;
    }
    const st = g.cause === 'fine' ? '' : g.severity > 0.45 ? 'fail' : 'tight';
    const o = g.organ >= 0 ? this.places[g.organ]! : null;
    let text = 'Every need is met in this phase.';
    if (g.cause !== 'fine') {
      const s = o ? this.snap.organs[g.organ]! : null;
      const verb = o && /^(armL|armR|legL|legR|brain|cor|torso|gut|liver)$/.test(o.id) ? 'gets' : '';
      text = this.told ? sentence(g, this.design, this.places, this.net)
        : g.cause === 'no-supply' ? `${o!.short}: no blood yet` : g.cause === 'no-return' ? `${o!.short}: no way back yet`
          : g.cause === 'hot' ? `Only ${pct(this.snap.heatOut / Math.max(0.1, this.snap.heatIn))} of the heat gets out` : g.cause === 'cold' ? 'The body cools down'
            : g.organ < 0 || g.cause === 'too-open' ? `Pressure is only ${this.snap.pa.toFixed(0)} mmHg` : `${o!.short} ${verb} ${pct(s!.sat)} of its oxygen`;
      if (this.told === 2) text = this.c.level.hint || text;
      if (this.told === 3) text = g.best ? `Look at ${g.best.kind === 'valve' ? `the ${GROUP_NAME[g.best.group!].toLowerCase()} valve` : vesselName(this.design, g.best.index, this.places, this.net)}. It has the most effect right now.` : 'No single change helps much here. Think about another route.';
      if (this.told >= 4) text = g.best ? concrete(g.best, this.design, this.places, this.net) : 'No single change helps much here. Think about another route.';
    }
    const next = this.told >= 4 ? null : this.told === 0 ? 'Why?' : 'Hint';
    clear(this.sayEl, h('div.say', { id: 'say', class: st, 'data-cause': g.cause },
      g.cause === 'fine' ? icon('check') : icon('warn'), h('span', text),
      g.cause !== 'fine' && next ? button(next, () => {
        sound.tap();
        this.told = this.told === 0 ? 1 : Math.max(2, Math.min(4, this.told + 1));
        this.hints = Math.max(this.hints, this.told - 1);
        this.point();
        this.drawSay();
        this.layout(true);
      }, { cls: 'soft', id: 'why' }) : this.told ? button('Close', () => { this.told = 0; this.app.scene.spot = null; this.drawSay(); this.layout(true); }, { cls: 'soft' }) : null));
  }
  /** Light up what the current sentence is about. */
  private point(): void {
    const g = this.diag;
    const { scene } = this.app;
    if (this.lesson) {
      if (this.mode !== 'edit' || this.stroke || this.drag || this.proposal) return;
      const p = this.sizing ? {} : this.pointer();
      if (!this.kept) this.editor.asleep = scene.asleep = asleep(this.lesson, this.situation());
      this.editor.wanted = new Set(p.dots ?? []);
      this.editor.simple = true;
      scene.spot = p.spot ?? null;
      scene.beckon.clear();
      for (const n of p.dots ?? []) scene.beckon.add(n);
      const back = p.wayBack ? this.editor.proposeReturn(p.wayBack) : null;
      scene.setGhost(back?.line ?? p.trace?.pts ?? null, back ? 'v' : p.trace?.kind);
      return;
    }
    if (!g || g.cause === 'fine') {
      scene.spot = null;
      return;
    }
    const place = (i: number): string | null => (i >= 0 ? this.places[i]!.id : null);
    if (this.told >= 3 && g.best) scene.spot = g.best.kind === 'vessel' ? this.design.vessels[g.best.index]!.id : place(g.best.index);
    else scene.spot = g.vessel >= 0 ? this.design.vessels[g.vessel]!.id : place(g.organ);
  }

  // ---------------------------------------------------------------- lesson

  private lessonNow(): Lesson | null {
    const { mode, level } = this.c;
    if (mode !== 'campaign') return null;
    const past = !!this.app.store.data.levels['long-walk']?.done;
    return this.slot.guide ?? !(this.slot.taught || (this.slot.done && past)) ? LESSONS[level.id] ?? null : null;
  }
  private situation(): Situation {
    const reach = connected(this.net);
    const b = this.diag?.best;
    const v = b?.kind === 'vessel' ? this.design.vessels[b.index] : undefined;
    return {
      design: this.design, organs: this.c.level.organs, fed: reach.in, drained: reach.out, sat: this.snap.organs.map((o) => o.sat),
      forecast: this.forecast, best: b && v ? { vessel: v.id, step: b.step, name: vesselName(this.design, b.index, this.places, this.net) } : null,
      loose: loose(this.design), read: this.read, limit: this.task.limit,
    };
  }
  private lessonStep(): Step | null {
    if (!this.lesson) return null;
    const s = this.situation();
    return LOOSE.done(s) ? this.lesson.steps[stepOf(this.lesson, s)]! : LOOSE;
  }
  /** Whether a lesson has come to the step that explains this. True when no step does. */
  private taught(id: string): boolean {
    return !this.lesson?.steps.some((x) => x.id === id) || this.read.has(id) || this.lessonStep()?.id === id;
  }
  private pointer(): Pointer {
    return (!this.kept && this.lessonStep()?.aim?.(this.situation())) || {};
  }
  /** Say the one thing to do now, and make the button it is about stand out. */
  private drawCoach(l: Lesson): void {
    const { sound, store } = this.app;
    const s = this.situation();
    const n = stepOf(l, s);
    const step = this.lessonStep()!;
    const aim = this.pointer();
    const safe = store.data.settings.palette;
    const say = (t: string): string => t.replaceAll('{red}', safe ? 'yellow' : 'red').replaceAll('{purple}', safe ? 'blue' : 'purple');
    const card = (title: string, text: string, act: HTMLElement | null = null): void =>
      clear(this.sayEl, h('div.coach', { id: 'say', role: 'status', 'data-step': step.id },
        h('div.steps', { role: 'img', 'aria-label': `Step ${n + 1} of ${l.steps.length}` }, ...l.steps.map((_, i) => h('i', { class: i < n ? 'done' : i === n ? 'on' : '' }))),
        h('b', title), h('p', say(text)), this.slip && !this.sizing ? h('p.slip', icon('warn'), h('span', say(this.slip))) : null, act));
    const next = (): void => {
      this.read.add(step.id);
      this.beckon();
      this.drawDock();
    };
    if (this.sizing) {
      const still = this.sizing.asked && aim.spot === this.sizing.id;
      if (still) card(step.id.startsWith('thin') ? 'Drag to the left, to 2' : step.id === 'tune' ? 'One size at a time' : 'Drag to the right, to 7', step.id.startsWith('thin') ? 'A thin vessel holds less blood, so more is left for the rest. Below you see what your change does.' : 'Below you see what your change does.', this.effect());
      else if (this.sizing.asked) card('That is good', 'Tap the check mark to go on.', this.effect());
      else card('Vessel size', 'Drag to make this vessel narrower or wider. Tap the check mark when you are done.', this.effect());
    } else if (this.kept) {
      const d = step.demo!;
      card(d.title, d.text, button(d.back, () => { sound.tap(); this.endDemo(); next(); }, { cls: 'solid', id: 'coach-next' }));
    } else {
      card(step.title, typeof step.text === 'string' ? step.text : step.text(s), step.button ? button(step.button, () => {
        sound.tap();
        if (step.remove) {
          for (const id of step.remove(s)) this.editor.remove(id);
          this.slip = '';
          this.compile();
          this.drawDock();
        } else if (step.demo) this.startDemo(step.demo);
        else next();
      }, { cls: 'solid', id: 'coach-next' }) : null);
    }
    const start = this.base.querySelector('#start');
    start?.classList.toggle('nudge', aim.ui === 'start');
    start?.classList.toggle('solid', aim.ui === 'start');
    start?.classList.toggle('soft', aim.ui !== 'start');
    this.base.querySelector('#done')?.classList.toggle('nudge', !!this.sizing?.asked && aim.spot !== this.sizing.id);
    this.bloodEl.classList.toggle('nudge', aim.ui === 'blood' || !!this.kept);
  }
  /** What this change of width does, in numbers: before and now. */
  private effect(): HTMLElement | null {
    const was = this.sizing;
    if (!was) return null;
    const row = (name: string, a: string, b: string): HTMLElement => h('div', h('span', name), h('em', a), icon('to'), h('strong', b));
    const min = (t: number): string => `${Math.max(1, Math.round(t / 60))} min`;
    const now = this.snap.organs;
    const legs = this.places.flatMap((p, i) => (p.kind === 'leg' ? [row(p.short, pct(was.sat[i]!), pct(now[i]!.sat))] : []));
    return h('div.effect', ...legs, was.time !== null && this.forecast ? row('Finish', min(was.time), min(this.forecast.time)) : null);
  }
  private startDemo(d: NonNullable<Step['demo']>): void {
    this.kept = cloneDesign(this.design);
    d.change(this.design);
    this.compile(false);
    this.drawDock();
  }
  private endDemo(): void {
    if (!this.kept) return;
    this.editor.design = this.kept;
    this.kept = null;
    this.compile();
    this.drawDock();
  }
  /** Without a lesson every dot is there and every line is allowed. */
  private freeHand(): void {
    this.slip = '';
    this.editor.asleep = this.editor.wanted = this.app.scene.asleep = new Set();
    this.editor.simple = false;
  }
  private setGuide(on: boolean): void {
    this.endDemo();
    this.slot.guide = on;
    this.read.clear();
    this.freeHand();
    this.lesson = this.lessonNow();
    this.intro = false;
    this.slot.seen = true;
    this.app.scene.spot = null;
    this.compile();
    this.drawTop();
    this.drawDock();
  }

  private dismissIntro(): void {
    if (!this.intro) return;
    this.intro = false;
    this.slot.seen = true;
    this.app.store.save();
  }

  /** Keep the body in the free area between the top and the dock. */
  private layout(animate: boolean): void {
    const { scene } = this.app;
    const top = this.top.offsetHeight - 4;
    const bottom = this.base.offsetHeight - (this.mode === 'edit' ? 12 : 6);
    if (Math.abs(scene.inset.top - top) < 3 && Math.abs(scene.inset.bottom - bottom) < 3 && animate && this.fitted) return;
    scene.inset = { top, bottom };
    this.fitted = true;
    scene.fit(animate);
  }
  private fitted = false;

  private openValves(): void {
    const redraw = (): void => {
      const s = this.base.scrollTop;
      this.open(valvePanel({
        groups: this.valves, views: this.views, view: this.view, plan: this.design.plan, close: () => this.sheet?.(),
        pick: (v) => { this.view = v; this.solve(); redraw(); },
        mark: () => this.editor.mark(),
        change: () => { this.solve(); this.persist(); }, redraw,
      }));
      this.base.scrollTop = s;
    };
    redraw();
  }
  private openRules(): void {
    const redraw = (): void => {
      const s = this.base.firstElementChild?.scrollTop ?? 0;
      this.app.scene.rules = this.design.rules;
      this.open(rulesPanel({
        rules: this.design.rules, slots: this.task.slots, valves: this.valves, kinds: [...new Set(this.task.organs.map((o) => o.kind))].filter((k) => k !== 'skin'),
        phases: this.task.ev.phases.length, close: () => this.sheet?.(), mark: () => this.editor.mark(), change: () => this.persist(), redraw,
      }));
      this.base.firstElementChild!.scrollTop = s;
    };
    redraw();
  }

  // ---------------------------------------------------------------- menu

  private menu(): void {
    this.endDemo();
    const { store, sound } = this.app;
    let close = (): void => {};
    const load = (d: Design | null, what: string): void => {
      if (!d) return this.app.toast('That did not work.');
      this.editor.mark();
      const known = new Set([...Object.keys(this.task.ports), ...Object.keys(d.nodes)]);
      d.vessels = d.vessels.filter((v) => known.has(v.a) && known.has(v.b));
      d.rules = d.rules.filter((r) => (r.act.kind === 'heart' || this.valves.includes(r.act.group))).slice(0, this.task.slots);
      this.editor.design = cloneDesign(d);
      this.proposal = null;
      close();
      this.compile();
      this.drawDock();
      sound.place();
      this.app.toast(what);
    };
    const slots = h('div.row', ...[0, 1, 2].map((i) => button(`Network ${i + 1}`, () => {
      this.persist();
      this.slot.slot = i;
      this.editor.load(this.slot.slots[i] ?? emptyDesign());
      this.proposal = null;
      close();
      this.compile();
      this.app.scene.settle();
      this.drawDock();
    }, { cls: `grow ${i === this.slot.slot ? 'solid' : 'soft'}` })));
    const others = LEVELS.filter((l) => l.id !== this.c.key && (store.data.levels[l.id]?.slots.some(Boolean) ?? false));
    const code = h('textarea', { 'aria-label': 'Network code', placeholder: 'Paste a network code here', spellcheck: false });
    const ghosts = this.slot.attempts.filter((a) => a.trace);
    const ghostRow = h('div.chips');
    const drawGhosts = (): void => clear(ghostRow,
      button('No ghost', () => { this.ghost = null; drawGhosts(); }, { cls: this.ghost ? '' : 'on' }),
      ...ghosts.slice(-8).reverse().map((a) => button(`${clock(a.time)}${a.trained ? ' trained' : ''}`, () => { this.ghost = a; drawGhosts(); }, { cls: this.ghost === a ? 'on' : '' })));
    drawGhosts();
    const el = h('div.sheet', { style: 'max-height:86vh' }, head('Network', () => close()), slots,
      h('div.row',
        button('Clear', () => { this.editor.mark(); Object.assign(this.design, { nodes: {}, vessels: [], next: this.design.next }); this.proposal = null; close(); this.compile(); this.drawDock(); sound.drop(); }, { icon: 'trash', cls: 'soft grow', disabled: !this.design.vessels.length }),
        this.lesson ? button('Skip the lesson', () => { close(); this.setGuide(false); }, { icon: 'book', cls: 'soft grow', id: 'skip-lesson' })
          : this.c.level.intro ? button('Explain again', () => { close(); if (this.c.mode === 'campaign' && LESSONS[this.c.level.id]) this.setGuide(true); else { this.intro = true; this.drawDock(); } }, { icon: 'book', cls: 'soft grow', id: 'explain' }) : null),
      toggle('Suggest the way back', store.data.settings.autoReturn, (v) => { store.data.settings.autoReturn = v; store.save(); }),
      others.length ? h('h3', 'Copy from another level') : null,
      others.length ? h('div.chips', ...others.map((l) => button(l.name, () => {
        const s = store.data.levels[l.id]!;
        load(fitTo(s.slots[s.slot] ?? s.slots.find(Boolean) ?? null, l.sport !== this.c.level.sport), `Copied from ${l.name}`);
      }))) : null,
      ghosts.length ? h('h3', 'Race a ghost') : null, ghosts.length ? ghostRow : null,
      h('h3', 'Share this network'),
      h('div.row',
        button('Copy code', () => {
          const text = encodeDesign(this.design);
          code.value = text;
          code.select();
          void (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => this.app.toast('Code copied')).catch(() => this.app.toast('Select the code below to copy it.'));
        }, { cls: 'soft grow', disabled: !this.design.vessels.length }),
        button('Load code', () => load(decodeDesign(code.value, this.task.ports), 'Network loaded'), { cls: 'soft grow', id: 'load-code' })), code);
    close = this.over(el);
  }

  // ---------------------------------------------------------------- run

  private startRun(): void {
    const { scene, sound } = this.app;
    if (this.sheet) this.sheet();
    this.endDemo();
    if (!this.net.closed) {
      const r = connected(this.net);
      const i = this.places.findIndex((_, k) => r.in[k] && !r.out[k]);
      const text = i >= 0 ? `Blood reaches ${this.places[i]!.name}, but has no way back.` : 'First draw a way from the heart to an organ and back.';
      scene.spot = i >= 0 ? this.places[i]!.id : null;
      sound.drop();
      this.app.toast(text);
      return;
    }
    if (this.c.maxVol && this.net.vesselVolume * 1000 > this.c.maxVol + 0.5) {
      sound.drop();
      this.app.toast(`The network holds ${Math.ceil(this.net.vesselVolume * 1000)} mL. This wave allows ${Math.round(this.c.maxVol)} mL.`);
      return;
    }
    this.persist();
    this.dismissIntro();
    this.mode = 'run';
    this.slot.tries++;
    this.seed = this.c.seed(this.slot.tries);
    this.net = compile(this.design, this.task.ports, this.task.organs, this.task.body);
    this.run = new Run(this.net, this.task.ev, { plan: this.design.plan, rules: cloneDesign(this.design).rules, seed: this.seed, record: true });
    this.acc = this.logAt = this.ending = 0;
    this.paused = false;
    this.told = 0;
    scene.spot = scene.selected = scene.selectedNode = null;
    scene.beckon.clear();
    scene.setGhost(null);
    scene.running = true;
    scene.speed = this.speed;
    scene.nodeIndex = this.net.index;
    sound.go();
    this.drawRunTop();
    this.drawRunDock();
    this.layout(true);
  }

  private vit: Record<string, { b: HTMLElement; box: HTMLElement }> = {};
  private lane: { fill: HTMLElement; me: HTMLElement; shade: HTMLElement | null; name: HTMLElement; time: HTMLElement } | null = null;
  private drawRunTop(): void {
    const run = this.run!;
    const lane = h('div.lane', ...run.segs.map((s) => h('i', { class: s.hard ? 'hard' : '', style: `flex:${s.work}` })));
    const fill = h('div.fill');
    const shade = this.ghost ? h('div.shade', icon('ghost')) : null;
    const me = h('div.me');
    add(lane, [fill, shade ?? h('span', { hidden: true }), me]);
    const name = h('b');
    const time = h('b.num');
    this.lane = { fill, me, shade, name, time };
    const cell = (id: string, label: string): HTMLElement => {
      const b = h('b');
      const box = h('div', b, h('span', label));
      this.vit[id] = { b, box };
      return box;
    };
    const vitals = h('div.vitals', cell('pa', 'mmHg'), cell('hr', 'bpm'), cell('lac', 'lactate'), cell('core', 'core °C'));
    clear(this.top, h('div.strip', { id: 'strip' }, h('div', { style: 'height:12px' }), lane, h('div.names', name, time)),
      this.lesson?.hide.vitals ? null : vitals);
    this.hudTick();
  }
  private hudTick(): void {
    const run = this.run;
    const l = this.lane;
    if (!run || !l) return;
    const p = run.progress * 100;
    l.fill.style.width = `${p}%`;
    l.me.style.left = `${p}%`;
    if (l.shade && this.ghost?.trace) {
      const t = run.t / 0.5;
      const tr = this.ghost.trace;
      const i = Math.min(tr.length - 1, Math.floor(t));
      const g = tr[i]! + ((tr[Math.min(tr.length - 1, i + 1)]! - tr[i]!) * (t - Math.floor(t)));
      l.shade.style.left = `${Math.min(1, g) * 100}%`;
    }
    const seg = run.segment;
    const ph = this.task.ev.phases[seg.phase]!;
    l.name.textContent = ph.random ? (this.task.ev.phases.length > 1 ? `${ph.name} · ${seg.label}` : seg.label) : ph.name;
    l.time.textContent = `${clock(run.eventTime)} / ${clock(this.task.limit)}`;
    const v = this.vit;
    const set = (id: string, text: string, level: '' | 'warn' | 'bad'): void => {
      v[id]!.b.textContent = text;
      v[id]!.box.className = level;
    };
    set('pa', run.pa.toFixed(0), run.pa < 58 ? 'bad' : run.pa < 70 ? 'warn' : '');
    set('hr', run.hr.toFixed(0), '');
    set('lac', run.lac.toFixed(1), run.lac > 14 ? 'bad' : run.lac > 9 ? 'warn' : '');
    set('core', run.core.toFixed(1), run.core > 39.7 ? 'bad' : run.core > 39 || run.core < 35.8 ? 'warn' : '');
  }
  private drawRunDock(): void {
    const { scene, sound, store } = this.app;
    if (this.sheet) return;
    clear(this.base, h('div.dock', this.lesson ? h('div.coach', h('p', this.lesson.run)) : null, this.legend(), this.lesson?.hide.lenses ? null : h('div.row', this.lensBar()),
      h('div.row',
        button('Stop', () => this.stopRun(), { icon: 'stop', cls: 'tool soft', id: 'stop' }),
        h('div.speeds', ...[1, 2, 4].map((k) => button(`${k}x`, () => {
          this.speed = k;
          store.data.settings.speed = k;
          store.save();
          if (!this.paused) scene.speed = k;
          sound.tap();
          this.drawRunDock();
        }, { cls: this.speed === k ? 'on' : '', id: 'x' + k }))),
        button(null, () => {
          this.paused = !this.paused;
          scene.speed = this.paused ? 0 : this.speed;
          this.drawRunDock();
        }, { icon: this.paused ? 'play' : 'pause', cls: 'tool solid', title: this.paused ? 'Continue' : 'Pause', id: 'pause' }))));
  }
  private stopRun(): void {
    this.app.sound.drop();
    this.run = null;
    this.toEdit(null);
  }

  private frame(dt: number): void {
    const { scene } = this.app;
    this.placeTags();
    if (this.mode !== 'run' || !this.run) return;
    const run = this.run;
    if (!this.paused && !run.done) {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= DT && !run.done && n++ < 24) {
        run.step();
        this.acc -= DT;
      }
      if (n >= 24) this.acc = 0;
      scene.effort += (Math.min(1, effortOf(run.segment.int)) - scene.effort) * Math.min(1, dt * 2.5 * this.speed);
    }
    scene.snap = run.snapshot(scene.snap && scene.snap !== this.snap ? scene.snap : undefined);
    scene.ruleOn = run.ruleOn;
    for (; this.logAt < run.log.length; this.logAt++) {
      const l = run.log[this.logAt]!;
      if (l.kind === 'rule-on') this.app.sound.nerve();
      if (l.kind === 'phase' && l.index > 0) this.app.sound.phase();
    }
    if (!scene.snap.organs.length) return;
    this.hud += dt;
    if (this.hud > 0.1) {
      this.hud = 0;
      this.hudTick();
      let worst = 1;
      scene.snap.organs.forEach((o, i) => {
        const p = this.places[i]!;
        if (p.kind !== 'skin' && (o.act > 0.3 || p.kind === 'brain' || p.kind === 'cor')) worst = Math.min(worst, o.sat);
      });
      this.app.sound.mood(scene.effort, Math.max(run.danger, worst < 0.6 ? 0.6 : 0), run.q);
    }
    if (run.done) {
      if (!this.ending) {
        this.hudTick();
        if (run.finished) scene.celebrate();
        else this.app.sound.fail();
      }
      this.ending += dt;
      if (this.ending > (run.finished ? 1.1 : 1.3)) this.finishRun();
    }
  }

  // ---------------------------------------------------------------- result

  private finishRun(): void {
    const run = this.run!;
    const { store, sound, scene } = this.app;
    this.run = null;
    const result = resultOf(run, this.task);
    const trained = this.c.perks.length > 0;
    const best = trained ? this.slot.trained : this.slot.natural;
    const before = { ...best };
    let attempt: Attempt | null = null;
    if (result.completed) {
      const trace: number[] = [];
      for (let t = 0, i = 0; t <= run.t + 0.5; t += 0.5) {
        while (i < run.frames.length - 1 && run.frames[i]!.t < t) i++;
        trace.push(Math.round(run.frames[i]!.progress * 1000) / 1000);
      }
      attempt = { time: Math.round(result.time * 10) / 10, energy: Math.round(result.energy * 1000) / 1000, vol: Math.round(result.vol * 10) / 10, trained, at: Date.now(), code: encodeDesign(this.design), trace };
      this.slot.attempts.push(attempt);
      if (this.slot.attempts.length > 40) this.slot.attempts.splice(this.slot.attempts.findIndex((a) => a.time > this.slot.natural.time! || a.trained), 1);
      for (const a of AIMS) if (best[a] === undefined || attempt[a] < best[a]!) best[a] = attempt[a];
      if (!this.slot.done && this.c.mode === 'campaign') store.data.points += this.c.level.points;
      this.slot.done = true;
      this.slot.seen = true;
      if (this.lesson) this.slot.taught = true;
      delete this.slot.guide;
      this.ghost = this.slot.attempts.filter((a) => a.trace && a.trained === trained).reduce((a, b) => (b.time < a.time ? b : a), attempt);
      sound.win(Math.max(...AIMS.map((a) => medal(this.c.targets, a, attempt![a]))));
    }
    const { frame, diag } = this.analyse(run);
    this.lastRun = { run, result, attempt, before, diag, frame, net: run.net };
    discover(store.data, run, this.task, result, this.design);
    store.save();
    this.c.onResult?.(result, run);
    scene.speed = 1;
    this.brief = !!this.lesson?.hide.scores;
    if (result.completed) this.lesson = this.lessonNow();
    if (!this.lesson) this.freeHand();
    this.openResult();
  }

  /** The moment that decided the run, and what was wrong at that moment. */
  private analyse(run: Run): { frame: number; diag: Diagnosis } {
    const f = run.frames;
    let frame = 0;
    if (run.fail) {
      const back = run.fail === 'heat' ? 1 : 4;
      frame = f.findIndex((x) => x.t >= run.t - back);
    } else {
      let low = 0.97;
      frame = Math.floor(f.length / 2);
      f.forEach((x, i) => {
        const work = effortOf(this.task.ev.phases[x.phase]!.int) > 0.5 || isRandom(this.task.ev);
        if (x.t > 3 && work && x.perf < low) {
          low = x.perf;
          frame = i;
        }
      });
    }
    return { frame: Math.max(0, frame), diag: this.diagnoseFrame(run, Math.max(0, frame)) };
  }
  private diagnoseFrame(run: Run, i: number): Diagnosis {
    const s = run.frames[i]!;
    const p = this.task.ev.phases[s.phase]!;
    const c = condOf(s, condFor(run.net, {}, undefined, { need: p.need, weight: p.weight, skinTemp: p.skinTemp ?? this.task.body.skinTemp }));
    return diagnose(run.net, c, this.valves, this.long);
  }
  private spotOf(g: Diagnosis): string | null {
    return g.vessel >= 0 ? this.design.vessels[g.vessel]?.id ?? null : g.organ >= 0 ? this.places[g.organ]!.id : null;
  }

  private openResult(): void {
    const L = this.lastRun!;
    const { scene, sound } = this.app;
    const { result: r, run } = L;
    this.mode = 'result';
    this.timeline = null;
    this.sheet = null;
    this.drawTop();
    scene.running = true;
    scene.speed = 0.6;
    scene.snap = run.frames[L.frame]!;
    scene.ruleOn = [];
    scene.effort = 0.2;
    scene.spot = r.completed ? null : this.spotOf(L.diag);
    const slow = r.finished && r.time > this.task.limit;
    const title = r.fail ? FAIL[r.fail].title : r.completed ? (this.isRecord(L) ? 'New best' : 'Finished') : slow ? 'Too slow' : 'Finished, but not all goals';
    const why = sentence(L.diag, this.design, this.places, run.net);
    const line = r.fail ? (r.fail === 'pressure' && L.diag.cause === 'too-open' ? why : `${FAIL[r.fail].line} ${why}`) : r.completed ? (this.c.level.learned && this.slot.attempts.length <= 1 ? this.c.level.learned : L.diag.cause === 'fine' ? 'Nothing held you back.' : `What cost you most: ${why.charAt(0).toLowerCase()}${why.slice(1)}`) : slow ? `${clock(r.time)}, and the limit is ${clock(this.task.limit)}. ${why}` : this.c.level.goals.map((g, i) => (r.goals[i]! < g.min ? `${GROUP_NAME[g.organ as 'gut'] ?? 'One organ'} got ${Math.floor(r.goals[i]! * 100)}% of its need on average, and this event asks for ${Math.round(g.min * 100)}%.` : '')).join(' ');
    const score = (a: Aim): HTMLElement => {
      const m = medal(this.c.targets, a, r[a]);
      const was = L.before[a];
      const d = was === undefined ? 0 : r[a] - was;
      const goal = this.c.targets?.[a][Math.min(3, m)];
      const next = m < 4 && goal ? `${['', 'Silver', 'Gold', 'Elite'][m]} ${a === 'time' ? clock(goal) : a === 'energy' ? goal.toFixed(2) : goal}` : 'Elite';
      return h('div.score', { 'data-aim': a, 'data-medal': m }, h('span', AIM_NAME[a]), h('b', a === 'time' ? clock(r[a]) : a === 'energy' ? r[a].toFixed(2) : r[a].toFixed(0), a === 'time' ? null : h('small.mute', { style: 'font:500 .55em Mona' }, a === 'energy' ? ' kJ' : ' mL')),
        this.c.targets ? pip(m) : null,
        was !== undefined && Math.abs(d) > 0.004 ? h('em', { class: d < 0 ? 'better' : 'mute' }, `${d < 0 ? '−' : '+'}${a === 'time' ? clock(Math.abs(d)) : a === 'energy' ? Math.abs(d).toFixed(2) : Math.abs(d).toFixed(0)}`) : h('em.mute', this.c.targets ? next : ''));
    };
    const goals = this.c.level.goals.map((g, i) => h('div.goal', { class: r.goals[i]! >= g.min ? 'better' : 'con' }, icon(r.goals[i]! >= g.min ? 'check' : 'warn'), `${g.text}: ${Math.floor(r.goals[i]! * 100)}%`));
    const more = this.slot.attempts.length > 1;
    clear(this.base, h('div.sheet', { id: 'result', 'data-fail': r.fail ?? '', 'data-done': String(r.completed) },
      h('div', h('h1', title), h('p', { style: 'margin-top:6px', id: 'why-text' }, line)),
      r.completed ? h('div.scores', ...AIMS.filter((a) => a === 'time' || !this.brief).map(score)) : null, ...goals,
      h('div.row',
        button('What happened', () => { sound.tap(); this.openReplay(L.frame); }, { icon: 'chart', cls: 'tool soft', id: 'replay' }),
        more && r.completed ? button('All attempts', () => { sound.tap(); this.openPareto(); }, { icon: 'target', cls: 'tool soft', id: 'pareto' }) : null),
      this.c.oneShot ? button(r.completed ? this.c.nextLabel : 'See the score', () => this.c.next(), { cls: 'start solid', id: 'next' })
        : h('div.row',
          button(r.completed ? 'Improve' : 'Change the network', () => this.toEdit(r.completed ? null : L.diag), { cls: r.completed ? 'tool soft' : 'start solid', id: 'improve' }),
          r.completed ? button(this.c.nextLabel, () => this.c.next(), { cls: 'start solid', id: 'next' }) : null)));
    this.layout(true);
  }
  private isRecord(L: NonNullable<Play['lastRun']>): boolean {
    return !!L.attempt && AIMS.some((a) => L.before[a] !== undefined && L.attempt![a] < L.before[a]! - 0.004);
  }

  private openReplay(at: number): void {
    const L = this.lastRun!;
    const { scene } = this.app;
    this.mode = 'replay';
    const text = h('span');
    const time = h('b.num');
    let timer = 0;
    let diag = L.diag;
    const vital = this.places.findIndex((p) => p.kind === 'leg' || p.kind === 'arm');
    const worst = L.diag.organ >= 0 && this.places[L.diag.organ]!.kind !== 'skin' ? L.diag.organ : Math.max(0, vital);
    const tl = (this.timeline = new Timeline(L.run.frames, L.run.log, worst, L.run.firstTrouble, (i) => {
      const s = L.run.frames[i]!;
      scene.snap = s;
      scene.effort = 0.3;
      const p = this.task.ev.phases[s.phase]!;
      time.textContent = `${clock(s.t * this.task.ev.timeScale)} · ${p.name}`;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        diag = this.diagnoseFrame(L.run, i);
        text.textContent = sentence(diag, this.design, this.places, L.net);
        scene.spot = this.spotOf(diag);
      }, 70);
    }));
    clear(this.base, h('div.sheet', { id: 'timeline' },
      h('div.head', h('div', h('h2', 'What happened'), time), button(null, () => this.openResult(), { icon: 'close', cls: 'round soft', title: 'Close' })),
      tl.el, h('p', { style: 'min-height:2.8em' }, text), this.lensBar(),
      this.c.oneShot ? null : button(L.run.fail || L.diag.cause !== 'fine' ? 'Fix this' : 'Back to the network', () => {
        const s = L.run.frames[tl.at]!;
        const id = this.task.ev.phases[s.phase]!.id;
        const same = this.views.filter((v) => v.id === id);
        this.view = same.length > 1 ? (s.organs.some((o) => o.act > 0.6) ? same[0]! : same[1]!) : same[0] ?? this.view;
        this.toEdit(diag);
      }, { cls: 'start solid', id: 'fix' })));
    requestAnimationFrame(() => tl.set(at));
    this.layout(true);
  }

  private openPareto(): void {
    const axes: [Aim, Aim][] = [['time', 'vol'], ['time', 'energy'], ['energy', 'vol']];
    let axis = axes[0]!;
    let picked: Attempt | null = this.lastRun?.attempt ?? null;
    const box = h('div.plot');
    const info = h('div.row');
    const chips = h('div.chips');
    const list = this.slot.attempts;
    let close = (): void => {};
    const draw = (): void => {
      const p = pareto(list, axis[0], axis[1], this.lastRun?.attempt ?? null, this.c.targets, picked);
      box.innerHTML = p.svg;
      (box.firstElementChild as SVGElement).style.cssText = 'width:100%;height:100%';
      box.onclick = (e) => {
        const r = box.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        picked = p.at.reduce((a, b) => (Math.hypot((b.x - x) * 2, b.y - y) < Math.hypot((a.x - x) * 2, a.y - y) ? b : a)).a;
        draw();
      };
      clear(chips, ...axes.map((a) => button(`${AIM_NAME[a[0]]} · ${AIM_NAME[a[1]]}`, () => { axis = a; draw(); }, { cls: a === axis ? 'on' : '' })));
      clear(info, picked ? h('div.grow', h('b.num', AIMS.map((a) => show(a, picked![a])).join(' · ')), h('div.mute.small', picked.trained ? 'Trained' : 'Natural')) : null,
        picked ? button('Load', () => {
          const d = decodeDesign(picked!.code, this.task.ports);
          if (!d) return;
          close();
          this.toEdit(null);
          this.editor.mark();
          this.editor.design = d;
          this.compile();
          this.drawDock();
        }, { cls: 'soft' }) : null);
    };
    draw();
    close = this.over(h('div.sheet', head('All attempts', () => close(), 'Tap a dot to see that network'), chips, box, info));
  }

  private toEdit(d: Diagnosis | null): void {
    const { scene } = this.app;
    this.mode = 'edit';
    this.run = null;
    this.timeline = null;
    this.sheet = null;
    this.paused = false;
    scene.running = false;
    scene.speed = 1;
    scene.spot = null;
    this.told = 0;
    this.compile(false);
    if (d && d.cause !== 'fine') {
      this.told = 1;
      this.diag = d;
      scene.spot = this.spotOf(d);
      clearTimeout(this.diagTimer);
    }
    this.drawTop();
    this.drawDock();
    this.layout(true);
  }

  // ---------------------------------------------------------------- labels

  private placeTags(): void {
    const { scene } = this.app;
    const s = scene.snap;
    const roomy = scene.cam.s > 3.9 || this.places.length <= 6;
    this.places.forEach((p, i) => {
      const t = this.tags[i]!;
      const o = s?.organs[i];
      const [x, y] = scene.project(p.c);
      let text = '';
      let small = '';
      let cls = 'tag';
      if (o) {
        const idle = o.act < 0.08 && (p.kind === 'leg' || p.kind === 'arm' || p.kind === 'torso');
        text = idle && o.sat > 0.98 ? 'rest' : pct(o.sat);
        const st = state(o.sat);
        if (o.flow < 0.005) {
          text = this.mode === 'edit' ? '' : '0%';
          cls += this.mode === 'edit' ? '' : ' fail';
        } else cls += st === 'ok' ? '' : ` ${st}`;
        // a lens swaps the number for its own; the ring keeps showing the need
        if (o.flow > 0.005 && this.lens === 'pressure') text = s!.np[this.net.oIn[i]!]!.toFixed(0);
        else if (o.flow > 0.005 && this.lens === 'oxygen') text = `${((o.o2in / this.task.body.o2) * 100).toFixed(0)}%`;
        else if (o.flow > 0.005 && this.lens === 'heat') text = p.kind === 'skin' ? `−${(s!.heatOut / Math.max(1, this.places.filter((q, k) => q.kind === 'skin' && s!.organs[k]!.flow > 0.005).length)).toFixed(0)}` : `+${(o.uptake * 16).toFixed(0)}`;
        else if (roomy && o.flow > 0.005) small = `${o.flow.toFixed(1)} L`;
      }
      const fs = Math.round(Math.min(26, Math.max(13, p.r * scene.cam.s * 0.46)));
      t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      const key = `${text}|${small}|${cls}|${fs}`;
      if (key !== t.last) {
        t.last = key;
        t.num.data = text;
        t.small.textContent = small;
        t.el.className = cls;
        t.el.style.fontSize = `${fs}px`;
      }
    });
    if (this.lens === 'pressure' !== this.notes.length > 0) {
      for (const n of this.notes) n.el.remove();
      this.notes = this.lens === 'pressure' ? [[15, 60], [-16, 60]].map((at) => {
        const el = h('div.tag.note');
        this.labels.appendChild(el);
        return { el, at: at as Pt };
      }) : [];
    }
    this.notes.forEach((n, k) => {
      const [x, y] = scene.project(n.at);
      n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      n.el.textContent = `${(k ? s?.pv : s?.pa)?.toFixed(0) ?? 0}`;
    });
  }

  private key(e: KeyboardEvent): void {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const { scene } = this.app;
    if (e.key === 'Escape') this.back();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && this.mode === 'edit') this.step(e.shiftKey ? 'redo' : 'undo');
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && this.mode === 'edit') this.step('redo');
    else if (e.key === 'Delete' && scene.selected) {
      const id = scene.selected;
      this.sheet?.();
      this.editor.remove(id);
      this.compile();
    } else if (/^[1-4]$/.test(e.key) && !e.ctrlKey) {
      this.lens = scene.lens = LENSES[Number(e.key) - 1]![0];
      if (this.mode === 'edit' && !this.sheet) this.drawDock();
      if (this.mode === 'run') this.drawRunDock();
    }
  }
}

const pct = (x: number): string => `${Math.floor(Math.min(1, Math.max(0, x)) * 100 + 0.001)}%`;

/** Networks copied between sports keep their shape; only loose ends towards moved organs differ. */
function fitTo(d: Design | null, moved: boolean): Design | null {
  if (!d) return null;
  const c = cloneDesign(d);
  if (moved) for (const v of c.vessels) if (/^arm/.test(v.a) || /^arm/.test(v.b)) v.pts = [];
  return c;
}
