import 'pixi.js/unsafe-eval'; // also runs under a strict content security policy
import { Application, Container, Graphics, Matrix, RenderTexture, Sprite } from 'pixi.js';
import { anatomy, AORTA, CAVA, HEART, type OrganPlace } from '../content/anatomy';
import { muscleOf } from '../sim/body';
import type { Design, DVessel, Ports } from '../sim/design';
import { controls } from '../sim/design';
import { curve, dist, type Pt } from '../sim/geom';
import { GROUP_OF } from '../sim/body';
import type { Rule, Snap, Sport } from '../sim/types';
import { BodyView, REGION } from './body';
import { glyphBatch, organBatch, ribbonBatch, type Batch } from './mesh';
import * as pal from './palette';
import { Warp } from './pose';

export type Lens = 'flow' | 'pressure' | 'oxygen' | 'heat';

interface VesselView {
  v: DVessel;
  i: number;
  /** Rest samples and their warped copies, x and y interleaved. */
  rest: Float32Array;
  now: Float32Array<ArrayBufferLike>;
  n: number;
  len: number;
  /** Distance from the heart along the arteries, for the pulse wave. */
  from: number;
  radius: number;
  grow: number;
  cells: Float32Array;
  /** Per sample: 1 where a vessel drawn later runs over this one. */
  under: Uint8Array;
}

export interface Stroke {
  pts: Pt[];
  kind: 'a' | 'v' | null;
  target: Pt | null;
  valid: boolean;
}

export const radiusOf = (size: number): number => 0.56 * 2 ** (size / 4);
const QUALITY = [
  { cells: 900, dpr: 2.5 }, { cells: 520, dpr: 2 }, { cells: 300, dpr: 1.5 }, { cells: 150, dpr: 1.15 },
];
/** The night-blue that vessels fade into, and the dark edge that separates them where they cross. */
const NIGHT: pal.RGB = [0.07, 0.09, 0.16];
const CASING: pal.RGB = [0.02, 0.03, 0.06];
const EDGE = 0.55;
const towards = (a: pal.RGB, b: pal.RGB, k: number): pal.RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ORGAN_TYPE = { leg: 0, arm: 0, torso: 0, brain: 1, gut: 2, liver: 3, skin: 4, cor: 5 } as const;

/** Draws one athlete and one network. Reads simulation snapshots and never changes them. */
export class Scene {
  readonly app = new Application();
  readonly world = new Container();
  private body!: BodyView;
  private organs!: Batch;
  private tubes!: Batch;
  private glyphs!: Batch;
  private cells!: Batch;
  private readonly warp = new Warp();
  private loupe!: Sprite;
  private loupeTex!: RenderTexture;
  private loupeRing!: Graphics;

  sport: Sport = 'run';
  places: OrganPlace[] = [];
  private design: Design | null = null;
  private views: VesselView[] = [];
  private ghost: { rest: Float32Array; kind: 'a' | 'v' } | null = null;
  private stubs: { rest: Float32Array; o2: number; r: number }[] = [];
  snap: Snap | null = null;
  lens: Lens = 'flow';
  running = false;
  /** Game seconds per real second while running; 0 pauses the blood. */
  speed = 1;
  /** 0..1, how hard the athlete works. Drives the movement. */
  effort = 0;
  dim = 1;
  reduced = false;
  /** Title screen: only the body and its blood, no gauges. */
  bare = false;
  stroke: Stroke | null = null;
  selected: string | null = null;
  selectedNode: string | null = null;
  /** Vessel or organ the diagnosis points at. */
  spot: string | null = null;
  /** Ports that beckon, e.g. where a drawing can start. */
  beckon = new Set<string>();
  rules: Rule[] = [];
  ruleOn: boolean[] = [];
  loupeAt: { x: number; y: number; world: Pt } | null = null;

  /** Camera: world cm at the centre of the free area, and pixels per cm. */
  cam = { x: 0, y: 90, s: 3.3 };
  private goal: { x: number; y: number; s: number } | null = null;
  inset = { top: 90, bottom: 170 };
  private time = 0;
  beat = 0;
  /** 1 at the moment of a beat, falling to 0. */
  thump = 0;
  private breath = 0;
  private stride = 0;
  private quality = 0;
  private slow = 0;
  private fast = 0;
  onBeat: (() => void) | null = null;
  onFrame: ((dt: number) => void) | null = null;
  burst: { x: number; y: number; vx: number; vy: number; life: number; o2: number }[] = [];

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      preference: 'webgl', backgroundAlpha: 0, antialias: false, autoDensity: true, resizeTo: host,
      resolution: Math.min(window.devicePixelRatio || 1, QUALITY[0]!.dpr), powerPreference: 'high-performance',
    });
    host.appendChild(this.app.canvas);
    this.body = new BodyView(this.app.renderer);
    this.organs = organBatch(600);
    this.tubes = ribbonBatch(16000);
    this.glyphs = glyphBatch(2400);
    this.cells = glyphBatch(6000);
    this.world.addChild(this.body.mesh, this.organs.mesh, this.tubes.mesh, this.cells.mesh, this.glyphs.mesh);
    this.app.stage.addChild(this.world);
    this.loupeTex = RenderTexture.create({ width: 132, height: 132, resolution: Math.min(2, window.devicePixelRatio || 1) });
    this.loupe = new Sprite(this.loupeTex);
    this.loupe.anchor.set(0.5);
    const mask = new Graphics().circle(0, 0, 64).fill(0xffffff);
    this.loupe.mask = mask;
    this.loupeRing = new Graphics().circle(0, 0, 65).stroke({ width: 2.5, color: 0xefe6d8, alpha: 0.9 }).circle(0, 0, 3).stroke({ width: 1.5, color: 0xefe6d8 });
    const back = new Graphics().circle(0, 0, 66).fill(0x0a0f1b);
    this.loupeGroup.addChild(back, mask, this.loupe, this.loupeRing);
    this.loupeGroup.visible = false;
    this.app.stage.addChild(this.loupeGroup);
    this.app.ticker.add((t) => this.frame(Math.min(0.1, t.deltaMS / 1000)));
  }
  private readonly loupeGroup = new Container();

  get width(): number {
    return this.app.screen.width;
  }
  get height(): number {
    return this.app.screen.height;
  }

  toWorld(px: number, py: number): Pt {
    const c = this.centre();
    return [(px - c[0]) / this.cam.s + this.cam.x, (py - c[1]) / this.cam.s + this.cam.y];
  }
  toScreen(p: Pt): Pt {
    const c = this.centre();
    return [(p[0] - this.cam.x) * this.cam.s + c[0], (p[1] - this.cam.y) * this.cam.s + c[1]];
  }
  /** Screen position of a body point including the current movement. */
  project(p: Pt): Pt {
    this.warp.at(p[0], p[1]);
    return this.toScreen([this.warp.x, this.warp.y]);
  }
  private centre(): Pt {
    return [this.width / 2, (this.inset.top + this.height - this.inset.bottom) / 2];
  }

  setAthlete(sport: Sport, organIds: string[]): void {
    this.sport = sport;
    const an = anatomy(sport);
    this.places = organIds.map((id) => an.organs[id]!);
    const c = (pts: Pt[], o2: number, r: number): { rest: Float32Array; o2: number; r: number } => ({ rest: flat(curve(pts, 1.5)), o2, r });
    this.stubs = [
      c([[2.5, 49], [5.5, 52], AORTA], 0.2, 1.9), c([CAVA, [-5.5, 52], [-2.5, 49]], 0.05, 1.9),
      c([[-2, 43], [-6, 38], [-11, 41]], 0.05, 1.1), c([[-11, 47], [-7, 46], [-2.5, 46]], 0.2, 1.1),
      c([[2, 43], [6, 38], [11, 41]], 0.05, 1.1), c([[11, 47], [7, 46], [2.5, 46]], 0.2, 1.1),
    ];
  }

  /** Fit the organs of this level into the free part of the screen. */
  fit(animate = true): void {
    let x0 = -16;
    let x1 = 16;
    let y0 = 34;
    let y1 = 66;
    for (const p of this.places) {
      const pad = p.r + 5;
      x0 = Math.min(x0, p.c[0] - pad);
      x1 = Math.max(x1, p.c[0] + pad);
      y0 = Math.min(y0, p.c[1] - pad);
      y1 = Math.max(y1, p.c[1] + pad);
    }
    const h = this.height - this.inset.top - this.inset.bottom;
    const half = Math.max(-x0, x1);
    const s = Math.min((this.width - 16) / (2 * half + 4), h / (y1 - y0 + 6), 6.2);
    this.goal = { x: 0, y: (y0 + y1) / 2, s };
    if (!animate || this.reduced) this.jump();
    this.body.show(this.sport, s * this.app.renderer.resolution);
  }
  fitWhole(animate = true): void {
    const h = this.height - this.inset.top - this.inset.bottom;
    const swim = this.sport === 'swim';
    const y0 = swim ? -22 : 0;
    const s = Math.min((this.width - 12) / 96, h / (184 - y0));
    this.goal = { x: 0, y: (y0 + 181) / 2, s };
    if (!animate) this.jump();
    this.body.show(this.sport, s * this.app.renderer.resolution);
  }
  focus(p: Pt, s = 6): void {
    this.goal = { x: p[0] * 0.8, y: p[1], s };
  }
  jump(): void {
    if (this.goal) Object.assign(this.cam, this.goal);
    this.goal = null;
  }
  panZoom(dx: number, dy: number, k: number, ox: number, oy: number): void {
    this.goal = null;
    const before = this.toWorld(ox, oy);
    this.cam.s = Math.min(16, Math.max(2, this.cam.s * k));
    const after = this.toWorld(ox, oy);
    this.cam.x = clamp(this.cam.x + before[0] - after[0] - dx / this.cam.s, -45, 45);
    this.cam.y = clamp(this.cam.y + before[1] - after[1] - dy / this.cam.s, -10, 185);
  }

  setDesign(d: Design | null, ports: Ports): void {
    const old = new Map(this.views.map((v) => [v.v.id, v]));
    this.design = d;
    const depth = d ? heartDistance(d, ports) : new Map<string, number>();
    this.views = (d?.vessels ?? []).map((v, i) => {
      const rest = flat(curve(controls(d!, ports, v), 1.7));
      const n = rest.length / 2;
      let len = 0;
      for (let k = 1; k < n; k++) len += Math.hypot(rest[2 * k]! - rest[2 * k - 2]!, rest[2 * k + 1]! - rest[2 * k - 1]!);
      const o = old.get(v.id);
      const a = depth.get(v.a) ?? 200;
      const b = depth.get(v.b) ?? 200;
      return {
        v, i, rest, now: new Float32Array(rest.length), n, len, from: v.kind === 'a' ? Math.min(a, b) * (a <= b ? 1 : -1) : 999,
        radius: o?.radius ?? 0.2, grow: o?.grow ?? 0, cells: o?.cells ?? new Float32Array(0), under: new Uint8Array(n),
      };
    });
    if (this.snap && this.snap.flow.length !== this.views.length) this.snap = null;
    this.stacked = '';
    this.deal();
  }
  setGhost(pts: Pt[] | null, kind: 'a' | 'v' = 'v'): void {
    this.ghost = pts ? { rest: flat(pts), kind } : null;
  }
  /** Skip the grow animation, e.g. when a level opens. */
  settle(): void {
    for (const v of this.views) {
      v.grow = 1;
      v.radius = radiusOf(v.v.size);
    }
  }

  /** Hand out the cell budget by how much blood each vessel holds. */
  private deal(): void {
    let total = 0;
    for (const v of this.views) total += v.len * 2 ** (v.v.size / 4);
    const budget = QUALITY[this.quality]!.cells;
    const per = Math.min(0.34, budget / Math.max(1, total));
    for (const v of this.views) {
      const n = Math.max(2, Math.round(v.len * 2 ** (v.v.size / 4) * per));
      if (v.cells.length === n * 3) continue;
      const c = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) {
        c[3 * k] = v.cells.length > 3 * k ? v.cells[3 * k]! : Math.random();
        const q = Math.random() * 2 - 1;
        c[3 * k + 1] = q * Math.abs(q) ** 0.3;
        c[3 * k + 2] = 0.7 + Math.random() * 0.6;
      }
      v.cells = c;
    }
  }

  vesselMid(id: string): Pt | null {
    const v = this.views.find((x) => x.v.id === id);
    if (!v) return null;
    const k = Math.floor(v.n / 2);
    return [v.rest[2 * k]!, v.rest[2 * k + 1]!];
  }

  celebrate(): void {
    const n = this.reduced ? 0 : 160;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 14 + Math.random() * 60;
      this.burst.push({ x: HEART[0], y: HEART[1], vx: Math.cos(a) * s, vy: Math.sin(a) * s - 18, life: 1.2 + Math.random() * 1.3, o2: 0.12 + Math.random() * 0.08 });
    }
  }

  private frame(dt: number): void {
    this.onFrame?.(dt);
    this.watchSpeed(dt);
    const sim = dt * (this.running ? this.speed : 1);
    this.time += dt;
    const hr = this.snap?.hr ?? 62;
    const before = this.beat;
    this.beat += (sim * hr) / 60;
    if (Math.floor(this.beat) !== Math.floor(before)) {
      this.thump = 1;
      this.onBeat?.();
    }
    this.thump = Math.max(0, this.thump - dt * 5);
    const calm = this.reduced ? 0 : 1;
    this.breath += sim * (0.9 + this.effort * 2.4);
    this.stride += sim * (this.sport === 'walk' ? 5 : this.sport === 'swim' ? 4.2 : 7.5) * (0.4 + 0.6 * this.effort);
    const amp = this.running ? calm * Math.min(1, this.effort * 1.1) * (this.sport === 'walk' ? 0.8 : 1.15) : 0;
    this.warp.set(this.sport, Math.sin(this.breath) * calm * 0.8, this.stride, amp);

    if (this.goal) {
      const k = 1 - Math.exp(-dt * 7);
      this.cam.x += (this.goal.x - this.cam.x) * k;
      this.cam.y += (this.goal.y - this.cam.y) * k;
      this.cam.s += (this.goal.s - this.cam.s) * k;
      if (Math.abs(this.goal.s - this.cam.s) < 0.004 && Math.abs(this.goal.y - this.cam.y) < 0.05) this.jump();
    }
    const c = this.centre();
    this.world.scale.set(this.cam.s);
    this.world.position.set(c[0] - this.cam.x * this.cam.s, c[1] - this.cam.y * this.cam.s);
    const px = 1 / this.cam.s / this.app.renderer.resolution;
    for (const b of [this.organs, this.tubes, this.glyphs, this.cells]) {
      b.uniforms.uniforms.uTime = this.time % 1000;
      b.uniforms.uniforms.uPx = px;
      b.uniforms.update();
      b.begin();
    }
    this.body.bend(this.warp);
    this.drawOrgans();
    this.drawTubes(dt);
    this.drawCells(sim, dt);
    this.drawGlyphs(px);
    for (const b of [this.organs, this.tubes, this.glyphs, this.cells]) b.end();
    this.drawLoupe();
  }

  private watchSpeed(dt: number): void {
    if (document.hidden || this.time < 2) return;
    if (dt > 1 / 42) this.slow += dt;
    else this.fast += dt;
    if (this.slow + this.fast < 3) return;
    if (this.slow > 1.6 && this.quality < 3) {
      this.quality++;
      this.app.renderer.resolution = Math.min(window.devicePixelRatio || 1, QUALITY[this.quality]!.dpr);
      this.app.resize();
      this.deal();
    }
    this.slow = this.fast = 0;
  }

  private shape(type: number, cx: number, cy: number, hw: number, hh: number, rot: number, col: pal.RGB, alpha: number, work: number, seed: number, phase: number): void {
    const b = this.organs;
    if (!b.room(4)) return;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const k = b.verts;
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? 1.25 : -1.25;
      const v = i > 1 ? 1.25 : -1.25;
      this.warp.at(cx + u * hw * c - v * hh * s, cy + u * hw * s + v * hh * c);
      b.data.set([this.warp.x, this.warp.y, u, v, col[0], col[1], col[2], alpha, type, work, seed, phase], (k + i) * 12);
    }
    b.verts += 4;
    b.quadIndex(k, k + 1, k + 2, k + 3);
  }

  private drawOrgans(): void {
    const { snap, dim } = this;
    const lens = this.lens;
    this.shape(6, 0, 45, 15.5, 15, 0, [0.62, 0.74, 0.95], 0.75 * dim, 0.18 + 0.3 * this.effort, 0, 0.5 + 0.5 * Math.sin(this.breath));
    const squeeze = this.thump * this.thump;
    this.shape(5, 0.6, 46.4, 6.9, 7.6, 0, pal.blood(0.17), dim, 0.35 + 0.5 * squeeze + 0.2 * this.effort, 0, squeeze);
    const an = anatomy(this.sport);
    this.places.forEach((p, i) => {
      const o = snap?.organs[i];
      const act = o?.act ?? 0;
      const sat = o?.sat ?? 0;
      let col: pal.RGB = [0.72, 0.8, 0.95];
      let work = 0.12;
      const flicker = o && sat < pal.FAILING && this.running && !this.reduced ? 0.75 + 0.25 * Math.sin(this.time * 23 + i * 7) * Math.sin(this.time * 9 + i) : 1;
      if (o) {
        work = muscleOf(p.kind) ? Math.min(1, act * 0.62) : p.kind === 'skin' ? Math.min(1, o.flow / 2.5) : Math.min(0.6, o.valve * 0.5);
        const warm = pal.blood(0.05 + 0.15 * Math.min(1, sat));
        const k = muscleOf(p.kind) ? 0.35 + 0.5 * Math.min(1, act) : 0.4;
        col = [col[0] + (warm[0] - col[0]) * k, col[1] + (warm[1] - col[1]) * k, col[2] + (warm[2] - col[2]) * k];
        if (lens === 'heat') col = pal.heat(p.kind === 'skin' ? -0.2 : act * 1.1);
      }
      work *= flicker;
      const a = dim * (this.spot && this.spot !== p.id ? 0.6 : 1);
      if (p.kind === 'leg') {
        const s = Math.sign(p.c[0]);
        this.shape(0, s * 10.6, 112, 8.2, 18, s * -0.07, col, a, work, i, 0);
        this.shape(0, s * 13.9, 151, 5.2, 12, s * 0.02, col, a * 0.75, work, i + 3, 0);
      } else if (p.kind === 'arm') {
        const bones = an.bones;
        const at = bones.findIndex((b) => Math.sign(b[3]) === Math.sign(p.c[0]) && Math.abs(b[0]) > 15 && b[2] === 6);
        const b = bones[at]!;
        const f = bones[at + 1]!;
        this.shape(0, (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, 5, dist([b[0], b[1]], [b[3], b[4]]) / 2 + 2, Math.atan2(b[4] - b[1], b[3] - b[0]) - Math.PI / 2, col, a, work, i, 0);
        this.shape(0, (f[0] + f[3]) / 2, (f[1] + f[4]) / 2, 3.6, dist([f[0], f[1]], [f[3], f[4]]) / 2 + 1, Math.atan2(f[4] - f[1], f[3] - f[0]) - Math.PI / 2, col, a * 0.75, work, i + 2, 0);
      } else if (p.kind === 'torso') {
        this.shape(0, -5, 72, 4.6, 15, 0, col, a * 0.7, work, i, 0);
        this.shape(0, 5, 72, 4.6, 15, 0, col, a * 0.7, work, i + 1, 0);
      } else if (p.kind === 'brain') this.shape(1, 0, 10.5, 7, 6.6, 0, col, a, work + 0.1, i, 0);
      else if (p.kind === 'gut') this.shape(2, p.c[0] - 2, p.c[1], 9.5, 8, 0, col, a, work, i, 0);
      else if (p.kind === 'liver') this.shape(3, p.c[0] + 1.5, p.c[1], 9.5, 7.5, 0, col, a, work, i, 0);
      else if (p.kind === 'skin') this.shape(ORGAN_TYPE.skin, p.c[0], p.c[1], 8.2, 8.2, 0, col, a, work, i, 0);
    });
  }

  /** One tube from samples that are already warped. */
  private tube(pts: Float32Array, n: number, upTo: number, radius: number, col: (t: number) => pal.RGB, alpha: number, glow: number, casing: number, plain: number, pulseFrom = 999, len = 1): void {
    const b = this.tubes;
    const count = Math.max(2, Math.min(n, Math.ceil(upTo * (n - 1)) + 1));
    if (!b.room(count * 2 + 4)) return;
    let start = b.verts;
    const margin = glow > 0.01 ? 2.2 : casing + 0.3;
    let s = 0;
    const dir = pulseFrom < 0 ? -1 : 1;
    const base = Math.abs(pulseFrom);
    const beat = this.beat - Math.floor(this.beat);
    const D = b.data;
    let nx = 0;
    let ny = 0;
    let ux = 0;
    let uy = 0;
    let c: pal.RGB = [0, 0, 0];
    let r = radius;
    const row = (x: number, y: number, cap: number): void => {
      const w = r + margin;
      for (let side = -1; side <= 1; side += 2) {
        const o = b.verts * 13;
        D[o] = x + nx * w * side; D[o + 1] = y + ny * w * side; D[o + 2] = w * side; D[o + 3] = s;
        D[o + 4] = c[0]; D[o + 5] = c[1]; D[o + 6] = c[2]; D[o + 7] = alpha;
        D[o + 8] = r; D[o + 9] = glow; D[o + 10] = casing; D[o + 11] = plain; D[o + 12] = cap;
        b.verts++;
      }
      const k = b.verts;
      if (k - start > 2) b.quadIndex(k - 4, k - 3, k - 2, k - 1);
    };
    const aim = (x: number, y: number): void => {
      ux = x;
      uy = y;
      nx = -y;
      ny = x;
    };
    for (let i = 0; i < count; i++) {
      const x = pts[2 * i]!;
      const y = pts[2 * i + 1]!;
      const p = Math.max(0, i - 1) * 2;
      const q = Math.min(n - 1, i + 1) * 2;
      const dx = pts[q]! - pts[p]!;
      const dy = pts[q + 1]! - pts[p + 1]!;
      const l = Math.max(1e-4, Math.hypot(dx, dy));
      if (i) s += Math.hypot(x - pts[2 * i - 2]!, y - pts[2 * i - 1]!);
      r = radius;
      c = col(i / (n - 1));
      if (base < 900) {
        // the pulse wave leaves the heart with each beat and fades on its way
        const d = base + (dir > 0 ? s : len - s);
        let w = beat - d / 130;
        w -= Math.floor(w);
        const e = Math.exp(-(((w - 0.12) * 9) ** 2)) * Math.exp(-d / 190);
        r *= 1 + 0.2 * e;
        const k = 0.16 * e;
        c = [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k * 0.8, c[2] + (1 - c[2]) * k * 0.7];
      }
      const e = r + margin;
      if (i > 0 && i < count - 1) {
        // a bend tighter than the tube is wide would fold the ribbon: end it round and start again
        const ax = x - pts[p]!;
        const ay = y - pts[p + 1]!;
        const bx = pts[q]! - x;
        const by = pts[q + 1]! - y;
        const la = Math.hypot(ax, ay);
        const lb = Math.hypot(bx, by);
        const cos = (ax * bx + ay * by) / Math.max(1e-6, la * lb);
        const half = Math.sqrt(Math.max(0, 1 - cos) / Math.max(1e-6, 1 + cos));
        if (la > 1e-3 && lb > 1e-3 && half * e > Math.min(la, lb) * 0.5 && b.room((count - i) * 2 + 8)) {
          aim(ax / la, ay / la);
          row(x, y, 0);
          row(x + ux * e, y + uy * e, e);
          start = b.verts;
          aim(bx / lb, by / lb);
          row(x - ux * e, y - uy * e, e);
          row(x, y, 0);
          continue;
        }
      }
      aim(dx / l, dy / l);
      if (i === 0) row(x - ux * e, y - uy * e, e);
      row(x, y, 0);
      if (i === count - 1) row(x + ux * e, y + uy * e, e);
    }
  }
  private readonly scratch: Float32Array = new Float32Array(1200);
  private warpAll(rest: Float32Array, out: Float32Array = this.scratch): Float32Array {
    for (let i = 0; i < rest.length; i += 2) {
      this.warp.at(rest[i]!, rest[i + 1]!);
      out[i] = this.warp.x;
      out[i + 1] = this.warp.y;
    }
    return out;
  }

  private lensColor(v: VesselView, t: number): pal.RGB {
    const s = this.snap;
    if (!s) return pal.blood(v.v.kind === 'a' ? 0.17 : 0.05);
    const i = v.i;
    switch (this.lens) {
      case 'pressure': {
        const a = this.nodePressure(v.v.a);
        const b = this.nodePressure(v.v.b);
        return pal.pressure(a + (b - a) * t);
      }
      case 'heat': return pal.heat(s.warm[i]!);
      case 'oxygen': return pal.blood(s.o2a[i]! + (s.o2b[i]! - s.o2a[i]!) * t);
      case 'flow': {
        const c = pal.blood(s.flow[i] === 0 ? (v.v.kind === 'a' ? 0.15 : 0.04) : s.o2a[i]! + (s.o2b[i]! - s.o2a[i]!) * t);
        const k = 0.6 + 0.25 * Math.min(1, Math.sqrt(Math.abs(s.flow[i]!) / 9));
        return [c[0] * k, c[1] * k, c[2] * k];
      }
    }
  }
  nodeIndex = new Map<string, number>();
  private nodePressure(name: string): number {
    const i = this.nodeIndex.get(name);
    return i === undefined || !this.snap ? 0 : this.snap.np[i]!;
  }

  private drawTubes(dt: number): void {
    const { snap, dim } = this;
    for (const s of this.stubs)
      this.tube(this.warpAll(s.rest), s.rest.length / 2, 1, s.r, () => (this.lens === 'pressure' ? pal.pressure(s.o2 > 0.1 ? snap?.pa ?? 80 : snap?.pv ?? 5) : towards(pal.blood(s.o2), NIGHT, 0.35)), dim, 0, 0.35, 0);
    // capillaries fan out inside each ring
    this.places.forEach((p, i) => {
      const o = snap?.organs[i];
      const open = o?.open ?? 0.3;
      const o2 = o?.o2in ?? 0;
      const after = o && o.flow > 0.001 ? Math.max(0, o2 - o.uptake / o.flow) : o2;
      const nc = 5;
      for (let k = 0; k < nc; k++) {
        const f = (k / (nc - 1) - 0.5) * 2;
        const m = this.bed(p, f);
        const lit = o && o.flow > 0.001;
        this.tube(this.warpAll(m), m.length / 2, 1, 0.2 + 0.24 * open, (t) => (lit ? (this.lens === 'heat' ? pal.heat(p.kind === 'skin' ? 0.7 - t : t * 1.2) : pal.blood(o2 + (after - o2) * t)) : [0.3, 0.36, 0.5]), dim * (lit ? 0.22 + 0.2 * open : 0.25), 0, 0, 0);
      }
    });
    const ease = 1 - Math.exp(-dt * (this.reduced ? 60 : 9));
    for (const v of this.stack()) {
      this.warpAll(v.rest, v.now);
      v.grow = Math.min(1, v.grow + dt * (this.reduced ? 20 : 2.6));
      v.radius += (radiusOf(v.v.size) - v.radius) * ease;
      const sel = v.v.id === this.selected;
      const spot = v.v.id === this.spot;
      const fade = this.spot && !spot ? 0.6 : 1;
      const alive = snap ? Math.min(1, 0.6 + Math.abs(snap.flow[v.i]!) * 0.5) : 0.65;
      const throb = spot && !this.reduced ? 0.5 + 0.5 * Math.sin(this.time * 4) : 0;
      // one crisp line around the vessel that is meant, instead of light over everything near it
      if (sel || spot) this.tube(v.now, v.n, 1, v.radius + EDGE + 0.55 + 0.2 * throb, () => (spot ? pal.AMBER : pal.BONE), 1, 0, 0, 1);
      this.tube(v.now, v.n, v.grow, v.radius + EDGE, () => CASING, 0.9 * dim, 0, 0, 1);
      this.tube(v.now, v.n, v.grow, v.radius, (t) => towards(NIGHT, this.lensColor(v, t), fade * alive), dim, 0, 0, 0, this.lens === 'flow' ? v.from : 999, v.len);
    }
    if (this.design && this.running)
      // during a run there are no knots to grab, so close the seams where vessels join
      for (const [name, at] of Object.entries(this.design.nodes)) {
        const v = this.views.filter((x) => x.v.a === name || x.v.b === name).sort((p, q) => q.radius - p.radius)[0];
        if (!v) continue;
        this.warp.at(at[0], at[1]);
        const flow = Math.min(1, 0.6 + Math.abs(snap?.flow[v.i] ?? 0) * 0.5);
        this.dot(this.cells, this.warp.x, this.warp.y, (v.radius * 0.85) / 0.75, towards(NIGHT, this.lensColor(v, v.v.a === name ? 0 : 1), flow), dim, 6, 0, 0, 0.12);
      }
    if (this.ghost) {
      // a suggestion: a faint tube with cells wandering the way the blood would go
      const n = this.ghost.rest.length / 2;
      const col = pal.blood(this.ghost.kind === 'a' ? 0.19 : 0.07);
      this.warpAll(this.ghost.rest);
      this.tube(this.scratch, n, 1, 1.25, () => col, 0.4, 0, 0, 0);
      const cells = Math.round(n / 3.2);
      for (let k = 0; k < cells; k++) {
        const at = ((k / cells + this.time * 0.22) % 1) * (n - 1);
        const j = Math.min(n - 2, Math.floor(at));
        const f = at - j;
        const x = this.scratch[2 * j]! * (1 - f) + this.scratch[2 * j + 2]! * f;
        const y = this.scratch[2 * j + 1]! * (1 - f) + this.scratch[2 * j + 3]! * f;
        this.dot(this.cells, x, y, 2.3, [Math.min(1, col[0] + 0.25), col[1] + 0.25, Math.min(1, col[2] + 0.2)], 0.9);
      }
    }
    if (this.stroke && this.stroke.pts.length > 1) {
      const f = flat(curve(this.stroke.pts, 1.5)).slice(0, 1200);
      const k = this.stroke.kind;
      const col: pal.RGB = k === 'a' ? pal.blood(0.2) : k === 'v' ? pal.blood(0.06) : pal.BONE;
      this.tube(f, f.length / 2, 1, 1.35, () => col, 1, this.stroke.valid ? 0.35 : 0, 0.3, 0);
    }
    this.drawNerves();
  }

  /** Vessels in drawing order. The one that is pointed at or selected comes last, so nothing runs over it. */
  private stack(): VesselView[] {
    const top = (v: VesselView): boolean => v.v.id === this.spot || v.v.id === this.selected;
    const key = `${this.spot}|${this.selected}`;
    if (this.stacked === key) return this.order;
    this.stacked = key;
    this.order = [...this.views.filter((v) => !top(v)), ...this.views.filter(top)];
    this.order.forEach((v, a) => {
      v.under.fill(0);
      for (const w of this.order.slice(a + 1)) {
        const r = radiusOf(w.v.size) + EDGE;
        for (let i = 0; i < v.n; i++)
          for (let k = 0; k < w.n && !v.under[i]; k++)
            if ((v.rest[2 * i]! - w.rest[2 * k]!) ** 2 + (v.rest[2 * i + 1]! - w.rest[2 * k + 1]!) ** 2 < r * r) v.under[i] = 1;
      }
    });
    return this.order;
  }
  private order: VesselView[] = [];
  private stacked = '';

  /** One capillary: an arc from inlet to outlet, f from −1 to 1 spreads them out. */
  private bed(p: OrganPlace, f: number): Float32Array {
    const key = p.id + this.sport + f;
    let m = this.bedCache.get(key);
    if (!m) {
      const dx = p.o[0] - p.i[0];
      const dy = p.o[1] - p.i[1];
      const l = Math.hypot(dx, dy);
      const mx = (p.i[0] + p.o[0]) / 2;
      const my = (p.i[1] + p.o[1]) / 2;
      // bulge away from the middle so the number in the ring stays readable
      const lean = ((p.c[0] - mx) * -dy + (p.c[1] - my) * dx) / l;
      const b = lean + f * p.r * 0.74;
      m = flat(curve([p.i, [mx + (-dy / l) * b - dx * 0.18, my + (dx / l) * b - dy * 0.18], [mx + (-dy / l) * b + dx * 0.18, my + (dx / l) * b + dy * 0.18], p.o], 1.3));
      this.bedCache.set(key, m);
    }
    return m;
  }
  private readonly bedCache = new Map<string, Float32Array>();

  nervePath(r: Rule, g: OrganPlace): Pt[] {
    const from: Pt = r.sensor === 'pressure' ? AORTA : r.sensor === 'heart' ? [0, 40] : r.sensor === 'lactate' ? CAVA : r.sensor === 'temp' ? [0, 30]
      : r.sensor === 'phase' ? [0, 12] : this.places.find((p) => p.kind === (r.organ ?? 'brain'))?.c ?? [0, 12];
    const to = g.i;
    // nerves swing out to the side, so they never hide under the vessels along the spine
    const side = Math.sign(from[0] + to[0]) || 1;
    const far = Math.min(13, 5 + dist(from, to) * 0.12);
    return curve([from, [from[0] * 0.6 + to[0] * 0.4 + side * far, from[1] * 0.6 + to[1] * 0.4], [from[0] * 0.25 + to[0] * 0.75 + side * far * 0.8, from[1] * 0.25 + to[1] * 0.75], to], 2);
  }
  private drawNerves(): void {
    this.rules.forEach((r, i) => {
      const act = r.act;
      const targets = act.kind === 'valve' ? this.places.filter((p) => GROUP_OF[p.kind] === act.group) : [{ i: HEART } as OrganPlace];
      const on = this.ruleOn[i] ?? false;
      for (const g of targets) {
        const f = flat(this.nervePath(r, g));
        this.tube(this.warpAll(f), f.length / 2, 1, on ? 0.6 : 0.34, () => pal.GOLD, on ? 1 : 0.7, on ? 0.35 : 0, 0.25, 0);
        if (on)
          for (let k = 0; k < 3; k++) {
            const t = (this.time * 1.3 + k / 3) % 1;
            const q = Math.floor(t * (f.length / 2 - 1)) * 2;
            this.dot(this.cells, this.scratch[q]!, this.scratch[q + 1]!, 2.6, [1, 0.92, 0.6], 1);
          }
      }
    });
  }

  private dot(b: Batch, x: number, y: number, r: number, c: pal.RGB, a: number, kind = 0, z = 0, w = 0, aa = 0.05): void {
    if (!b.room(4)) return;
    const k = b.verts;
    const D = b.data;
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? 1 : -1;
      const v = i > 1 ? 1 : -1;
      const o = (k + i) * 12;
      D[o] = x + u * r; D[o + 1] = y + v * r; D[o + 2] = u; D[o + 3] = v;
      D[o + 4] = c[0]; D[o + 5] = c[1]; D[o + 6] = c[2]; D[o + 7] = a;
      D[o + 8] = kind; D[o + 9] = aa; D[o + 10] = z; D[o + 11] = w;
    }
    b.verts += 4;
    b.quadIndex(k, k + 1, k + 2, k + 3);
  }

  private drawCells(sim: number, dt: number): void {
    const { snap } = this;
    const still = this.running && this.speed === 0;
    const aa = Math.min(0.24, 1 / this.cam.s / this.app.renderer.resolution / 0.6);
    const lensDim = this.lens === 'flow' ? 1 : this.lens === 'oxygen' ? 0.7 : 0.35;
    for (const v of this.views) {
      const f = snap ? snap.flow[v.i]! : 0;
      // mean speed in cm/s from flow and cross-section, capped so the eye can follow
      const speed = Math.sign(f) * Math.min(95, (Math.abs(f) * 1000) / 60 / (0.25 * 2 ** (v.v.size / 2)));
      const step = still ? 0 : ((speed === 0 ? 0 : speed) * Math.min(sim, dt * 2.2)) / v.len;
      const c = v.cells;
      const r = v.radius;
      const size = 0.42 + r * 0.2;
      const fade = this.spot && v.v.id !== this.spot ? 0.45 : 1;
      const stretch = Math.min(1, Math.abs(speed) / 60);
      for (let k = 0; k < c.length; k += 3) {
        let s = c[k]! + step * (1.25 - 0.55 * c[k + 1]! * c[k + 1]!);
        s -= Math.floor(s);
        c[k] = s;
        if (s > v.grow) continue;
        const at = s * (v.n - 1);
        const i = Math.min(v.n - 2, Math.floor(at));
        const q = at - i;
        if (v.under[q < 0.5 ? i : i + 1]) continue;
        const P = v.now;
        const x0 = P[2 * i]!;
        const y0 = P[2 * i + 1]!;
        const dx = P[2 * i + 2]! - x0;
        const dy = P[2 * i + 3]! - y0;
        const l = Math.max(1e-4, Math.hypot(dx, dy));
        const off = c[k + 1]! * r * 0.62;
        const o2 = snap ? (f === 0 ? (v.v.kind === 'a' ? 0.14 : 0.04) : snap.o2a[v.i]! + (snap.o2b[v.i]! - snap.o2a[v.i]!) * s) : v.v.kind === 'a' ? 0.16 : 0.05;
        const col = pal.blood(o2);
        const bright = (0.6 + 0.3 * stretch) * lensDim * fade * this.dim;
        this.dot(this.cells, x0 + dx * q - (dy / l) * off, y0 + dy * q + (dx / l) * off, size * c[k + 2]!, towards(col, [1, 1, 1], 0.55), bright, 6, 0, 0, aa);
      }
    }
    for (const b of this.burst) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 26 * dt;
      b.vx *= 1 - dt;
      b.life -= dt;
      this.dot(this.cells, b.x, b.y, 2.1, pal.blood(b.o2), Math.min(1, b.life));
    }
    if (this.burst.length) this.burst = this.burst.filter((b) => b.life > 0);
    if (!still)
      this.places.forEach((p, i) => {
        const o = snap?.organs[i];
        if (!o || o.flow < 0.005) return;
        const after = Math.max(0, o.o2in - o.uptake / o.flow);
        const n = Math.min(9, 2 + Math.round(o.flow * 1.4));
        for (let k = 0; k < n; k++) {
          const m = this.bed(p, ((k % 5) / 4 - 0.5) * 2);
          const t = (this.time * (0.35 + Math.min(0.9, o.flow * 0.16)) + k * 0.381) % 1;
          const j = Math.floor(t * (m.length / 2 - 1)) * 2;
          this.warp.at(m[j]!, m[j + 1]!);
          this.dot(this.cells, this.warp.x, this.warp.y, 0.5, towards(pal.blood(o.o2in + (after - o.o2in) * t), [1, 1, 1], 0.3), 0.55 * this.dim, 6, 0, 0, aa);
        }
      });
  }

  private drawGlyphs(px: number): void {
    const { snap, glyphs: g } = this;
    if (this.bare) return;
    this.places.forEach((p, i) => {
      const o = snap?.organs[i];
      this.warp.at(p.c[0], p.c[1]);
      const sat = o ? Math.min(1, Math.max(0, o.sat)) : 0;
      const st = pal.state(sat);
      const dry = !o || (o.flow < 0.005 && !this.running);
      const pulse = !dry && st === 'fail' ? (this.reduced ? 0.8 : 0.5 + 0.5 * Math.sin(this.time * 7)) : 0;
      const R = p.r / 0.86;
      this.dot(g, this.warp.x, this.warp.y, R, dry ? [0.5, 0.56, 0.68] : pal.ringColor(sat), this.dim * (this.spot && this.spot !== p.id ? 0.7 : 1), 1, o ? sat : 0, pulse, px / R);
      if (this.spot === p.id) this.dot(g, this.warp.x, this.warp.y, R * (1.3 + 0.08 * Math.sin(this.time * 5)), pal.AMBER, 0.9, 4, 0, 0, px / R);
    });
    const port = (name: string, at: Pt, out: boolean, col: pal.RGB, r = 3.6): void => {
      this.warp.at(at[0], at[1]);
      this.dot(g, this.warp.x, this.warp.y, r * 1.5, col, 1, 2, out ? 1 : 0, this.beckon.has(name) ? 1 : 0, px / r / 1.5);
    };
    if (!this.running) {
      for (const p of this.places) {
        port(p.id + '.i', p.i, false, pal.blood(0.19));
        port(p.id + '.o', p.o, true, pal.blood(0.075));
      }
    }
    port('A', AORTA, false, pal.blood(0.2), 4.2);
    port('V', CAVA, true, pal.blood(0.075), 4.2);
    if (this.design && !this.running)
      for (const [name, at] of Object.entries(this.design.nodes)) {
        const v = this.views.find((x) => x.v.a === name || x.v.b === name);
        this.warp.at(at[0], at[1]);
        const r = (v?.radius ?? 1) * 1.9 + 0.4;
        const sel = this.selectedNode === name;
        this.dot(g, this.warp.x, this.warp.y, sel ? r * 1.5 : r, sel ? pal.BONE : v?.v.kind === 'a' ? pal.blood(0.19) : pal.blood(0.08), 0.95, 5, 0, 0, px / r);
        if (sel) this.dot(g, this.warp.x, this.warp.y, 6.5, pal.BONE, 0.9, 4, 0, 0, px / 6.5);
      }
    const t = this.stroke?.target;
    if (t) this.dot(g, t[0], t[1], 5.6 + 0.4 * Math.sin(this.time * 12), pal.BONE, 1, 4, 0, 0, px / 5.6);
  }

  private drawLoupe(): void {
    const l = this.loupeAt;
    this.loupeGroup.visible = !!l;
    if (!l) return;
    const zoom = Math.max(7.5, this.cam.s * 1.9);
    const m = new Matrix(zoom / this.cam.s, 0, 0, zoom / this.cam.s, 0, 0);
    // the world container already carries the camera; map its screen space into the loupe
    const [sx, sy] = this.toScreen(l.world);
    m.tx = 66 - (sx * zoom) / this.cam.s;
    m.ty = 66 - (sy * zoom) / this.cam.s;
    this.app.renderer.render({ container: this.world, target: this.loupeTex, clear: true, clearColor: [0.03, 0.045, 0.08, 1], transform: m.append(this.world.localTransform) });
    this.loupeGroup.position.set(l.x, l.y);
  }

  resize(): void {
    this.app.resize();
  }
}

function clamp(x: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, x));
}
export function flat(p: Pt[]): Float32Array {
  const f = new Float32Array(p.length * 2);
  p.forEach((q, i) => {
    f[2 * i] = q[0];
    f[2 * i + 1] = q[1];
  });
  return f;
}

/** Shortest distance from the aorta to every arterial node. */
function heartDistance(d: Design, ports: Ports): Map<string, number> {
  const out = new Map<string, number>([['A', 0]]);
  for (let k = 0; k < d.vessels.length; k++) {
    let changed = false;
    for (const v of d.vessels) {
      if (v.kind !== 'a') continue;
      const p = controls(d, ports, v);
      let l = 0;
      for (let i = 1; i < p.length; i++) l += dist(p[i - 1]!, p[i]!);
      for (const [a, b] of [[v.a, v.b], [v.b, v.a]] as const) {
        const x = out.get(a);
        if (x !== undefined && x + l < (out.get(b) ?? Infinity)) {
          out.set(b, x + l);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return out;
}
export { REGION };
