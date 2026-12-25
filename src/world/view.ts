import { Container } from 'pixi.js';
import { BodyView } from '../render/body';
import { glyphBatch, organBatch, ribbonBatch, type Batch } from '../render/mesh';
import * as pal from '../render/palette';
import type { Scene } from '../render/scene';
import type { Pt } from '../sim/geom';
import type { Line } from './network';
import { CAP } from './network';
import type { World } from './days';
import { depthOf, gateOf, HEART, parentOf, partOf, place, zone, type Kind } from './places';

const NIGHT: pal.RGB = [0.07, 0.09, 0.16];
const CASING: pal.RGB = [0.02, 0.03, 0.06];
const DRY: pal.RGB = [0.36, 0.4, 0.52];
const SHAPE: Record<Kind, number> = { muscle: 0, brain: 1, gut: 2, liver: 3 };
const mix = (a: pal.RGB, b: pal.RGB, k: number): pal.RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** Half the width of a line on the screen, in pixels, when you look straight at its zone. */
const half = (size: number, z: string): number => (1.6 + 2.7 * Math.sqrt(size)) * (z === 'body' ? 0.72 : 1);
/** Radius of a place's ring in pixels. */
export const RING = 26;

export interface Hint {
  from?: Pt;
  to?: Pt;
  tap?: Pt;
  line?: Line;
}

/**
 * Draws the big body. The zone you look into is drawn live. Everything else, which can be more than a
 * thousand lines, sits in one buffer that is only rebuilt when the network or the zone changes.
 */
export class WorldView {
  readonly root = new Container();
  private readonly body: BodyView;
  private readonly organs = organBatch(400);
  private readonly web = ribbonBatch(72000);
  private readonly tubes = ribbonBatch(14000);
  private readonly cells = glyphBatch(5000);
  private readonly glyphs = glyphBatch(1200);
  /** Only the heart: it lies on top of the lines that start there. */
  private readonly front = organBatch(8);
  cam = { x: 0, y: 90, k: 3 };
  private goal = { x: 0, y: 90, k: 3 };
  inset = { top: 100, bottom: 190, left: 0 };
  time = 0;
  focus = 'body';
  selected: string | null = null;
  picked: string | null = null;
  stroke: { pts: Pt[]; to: Pt | null } | null = null;
  hint: Hint | null = null;
  private readonly phase = new Map<string, number>();
  private thump = 0;
  private lastBeat = 0;
  onBeat: (() => void) | null = null;
  /** After each frame, to put the labels in place. */
  onFrame: (() => void) | null = null;
  private readonly tick = (t: { deltaMS: number }): void => this.frame(Math.min(0.1, t.deltaMS / 1000));

  constructor(private readonly scene: Scene, private readonly world: World) {
    this.body = new BodyView(scene.app.renderer);
    this.root.addChild(this.body.mesh, this.organs.mesh, this.web.mesh, this.tubes.mesh, this.cells.mesh, this.glyphs.mesh, this.front.mesh);
    scene.app.stage.addChild(this.root);
    scene.away = true;
    scene.app.ticker.add(this.tick);
  }
  destroy(): void {
    this.scene.app.ticker.remove(this.tick);
    this.scene.away = false;
    this.root.destroy({ children: true });
  }

  // ---------------------------------------------------------------- camera

  /** Pixels per cm when a zone fills the free part of the screen. */
  scaleOf(z: string): number {
    const [, , w, h] = zone(z).box;
    const W = Math.min(this.scene.width - this.inset.left - 12, 760);
    return Math.max(0.5, Math.min(W / w, (this.scene.height - this.inset.top - this.inset.bottom) / h));
  }
  look(z: string, jump = false): void {
    this.focus = z;
    const [x, y, w, h] = zone(z).box;
    this.goal = { x: x + w / 2, y: y + h / 2, k: this.scaleOf(z) };
    if (jump || this.scene.reduced) this.cam = { ...this.goal };
    this.body.show('walk', this.scaleOf('body') * this.scene.app.renderer.resolution * 1.6);
    this.rebuild();
  }
  get settled(): boolean {
    return Math.abs(this.cam.k / this.goal.k - 1) < 0.004;
  }
  private get mid(): Pt {
    return [(this.scene.width + this.inset.left) / 2, (this.inset.top + this.scene.height - this.inset.bottom) / 2];
  }
  toWorld(x: number, y: number): Pt {
    const m = this.mid;
    return [(x - m[0]) / this.cam.k + this.cam.x, (y - m[1]) / this.cam.k + this.cam.y];
  }
  toScreen(p: Pt): Pt {
    const m = this.mid;
    return [(p[0] - this.cam.x) * this.cam.k + m[0], (p[1] - this.cam.y) * this.cam.k + m[1]];
  }

  // ---------------------------------------------------------------- the network that is not in focus

  rebuild(): void {
    const { net } = this.world;
    const b = this.web;
    b.begin();
    const far = this.goal.k;
    const f = depthOf(this.focus);
    const scale = new Map<string, number>();
    for (const l of net.lines) {
      if (l.zone === this.focus) continue;
      const inside = this.focus === 'body' || l.zone === this.focus || l.zone.startsWith(this.focus + '.');
      const d = depthOf(l.zone);
      // from up close the lines of the zones above would fill the whole screen
      if (!inside && d < f - 1) continue;
      let s = scale.get(l.zone);
      if (s === undefined) scale.set(l.zone, (s = this.scaleOf(l.zone)));
      const r = inside ? Math.max((half(l.size, l.zone) * 0.62) / s, (0.55 + 0.25 / Math.max(1, d - f)) / far) : (half(l.size, l.zone) * 0.6) / far;
      const flow = net.flow.get(l.id) ?? 0;
      const jam = net.jams.has(l.id);
      const col = jam ? pal.AMBER : flow ? pal.blood(0.18) : DRY;
      this.tube(b, l.pts, r, mix(NIGHT, col, inside ? (jam ? 0.9 : 0.62) : 0.3), inside ? 0.95 : 0.5, 0);
    }
    b.end();
  }

  // ---------------------------------------------------------------- every frame

  private frame(dt: number): void {
    this.time += dt;
    const { net } = this.world;
    const calm = this.scene.reduced;
    const e = calm ? 1 : 1 - Math.exp(-dt * 6.5);
    const c = this.cam;
    c.k *= Math.pow(this.goal.k / c.k, e);
    c.x += (this.goal.x - c.x) * e;
    c.y += (this.goal.y - c.y) * e;
    const rate = 1.05 + Math.min(1, net.pumped / 120) * 0.7;
    const beat = Math.floor(this.time * rate);
    if (beat !== this.lastBeat) {
      this.lastBeat = beat;
      this.thump = 1;
      this.onBeat?.();
    }
    this.thump = Math.max(0, this.thump - dt * 5);

    const m = this.mid;
    this.root.scale.set(c.k);
    this.root.position.set(m[0] - c.x * c.k, m[1] - c.y * c.k);
    const px = 1 / c.k;
    const aa = px / this.scene.app.renderer.resolution;
    for (const b of [this.organs, this.front, this.web, this.tubes, this.cells, this.glyphs]) {
      b.uniforms.uniforms.uTime = this.time % 1000;
      b.uniforms.uniforms.uPx = aa;
      b.uniforms.update();
      if (b !== this.web) b.begin();
    }
    const deep = depthOf(this.focus) > 1;
    this.body.mesh.alpha += ((deep ? 0.25 : 1) - this.body.mesh.alpha) * e;
    this.drawOrgans(deep);
    this.drawLines(dt, px);
    this.drawMarks(px);
    for (const b of [this.organs, this.front, this.tubes, this.cells, this.glyphs]) b.end();
    this.onFrame?.();
  }

  private share(id: string): number {
    const s = this.world.net.sum(id);
    return s.need ? Math.min(1, s.got / s.need) : 1;
  }
  private shape(type: number, x: number, y: number, hw: number, hh: number, rot: number, sat: number, work: number, alpha = 1, phase = 0, b = this.organs): void {
    if (!b.room(4)) return;
    const col = mix([0.72, 0.8, 0.95], pal.blood(0.05 + 0.15 * sat), 0.25 + 0.5 * sat);
    const [c, s, k] = [Math.cos(rot), Math.sin(rot), b.verts];
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? 1.25 : -1.25;
      const v = i > 1 ? 1.25 : -1.25;
      b.data.set([x + u * hw * c - v * hh * s, y + u * hw * s + v * hh * c, u, v, col[0], col[1], col[2], alpha, type, this.scene.reduced ? work * 0.3 : work, x, phase], (k + i) * 12);
    }
    b.verts += 4;
    b.quadIndex(k, k + 1, k + 2, k + 3);
  }
  private drawOrgans(deep: boolean): void {
    const { net } = this.world;
    const work = (part: string): number => Math.min(0.9, 0.22 * (net.work[part] ?? 1) + (net.parts.includes(part) ? 0.12 : 0));
    const sat = (id: string): number => (net.parts.includes(partOf(id)) ? this.share(id) : 0);
    if (deep) {
      // inside an organ: the organ itself is the room, with the way you came down fading behind it
      const Z = zone(this.focus);
      const up = zone(parentOf(this.focus));
      const R = up.r;
      this.shape(SHAPE[Z.kind], Z.c[0], Z.c[1], R * (Z.kind === 'muscle' ? 1.3 : 1.15), R * 1.4, 0, this.share(this.focus), 0.3 + 0.3 * (this.share(this.focus)), 1);
      return;
    }
    const sq = this.thump * this.thump;
    this.shape(6, 0, 45, 15.5, 15, 0, 0.1, 0.3, 0.75, 0.5 + 0.5 * Math.sin(this.time * 1.3));
    if (this.focus === 'body') {
      this.dot(this.glyphs, HEART[0], HEART[1], 9 / 0.75, CASING, 1, 6);
      this.dot(this.glyphs, HEART[0], HEART[1] + 0.3, 6.6 / 0.75, mix(NIGHT, pal.blood(0.19), net.free ? 0.1 : 0.42), 1, 6);
      for (let i = 0; i < 2; i++) this.shape(5, 0, 46, 7.6, 8.4, 0, net.free ? 0.2 : 1, 0.75 + 0.4 * sq, 1, sq, this.front);
    } else this.shape(5, 0.6, 46.4, 6.9, 7.6, 0, net.free ? 0.2 : 0.95, 0.35 + 0.5 * sq, 1, sq);
    for (const s of [-1, 1]) {
      const l = s < 0 ? 'legL' : 'legR';
      const a = s < 0 ? 'armL' : 'armR';
      this.shape(0, s * 10.8, 113, 8.2, 18, s * -0.07, sat(l + '.0'), work(l));
      this.shape(0, s * 13.9, 151, 5.2, 12.5, s * 0.02, sat(l + '.1'), work(l), 0.85);
      this.shape(0, s * 22.8, 51, 5, 15.5, s * -0.31, sat(a + '.0'), work(a));
      this.shape(0, s * 30, 75, 3.8, 12.5, s * -0.27, sat(a + '.1'), work(a), 0.85);
    }
    this.shape(1, 0, 10.5, 7, 6.8, 0, sat('head'), work('head') + 0.1);
    this.shape(3, -5.4, 73.5, 9, 6.6, 0, sat('belly.0'), work('belly'));
    this.shape(2, 6.8, 76.5, 6.2, 6.4, 0.5, sat('belly.1'), work('belly'));
    this.shape(2, 0, 89.5, 9.6, 7.8, 0, sat('belly.2'), work('belly'));
  }

  private tube(b: Batch, pts: Pt[], r: number, c: pal.RGB, alpha: number, flat: number, dx = 0, dy = 0): void {
    const n = pts.length;
    if (n < 2 || !b.room(n * 2 + 4)) return;
    const D = b.data;
    // room for a soft edge, in cm: a little more than one pixel
    const e = r + 1.6 / this.cam.k + r * 0.15;
    const row = (x: number, y: number, nx: number, ny: number, s: number, cap: number, link: boolean): void => {
      for (let side = -1; side <= 1; side += 2) {
        const o = b.verts * 13;
        D[o] = x + nx * e * side; D[o + 1] = y + ny * e * side; D[o + 2] = e * side; D[o + 3] = s;
        D[o + 4] = c[0]; D[o + 5] = c[1]; D[o + 6] = c[2]; D[o + 7] = alpha;
        D[o + 8] = r; D[o + 9] = 0; D[o + 10] = 0; D[o + 11] = flat; D[o + 12] = cap;
        b.verts++;
      }
      const k = b.verts;
      if (link) b.quadIndex(k - 4, k - 3, k - 2, k - 1);
    };
    let s = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[Math.max(0, i - 1)]!;
      const q = pts[Math.min(n - 1, i + 1)]!;
      const at = pts[i]!;
      const l = Math.max(1e-9, Math.hypot(q[0] - p[0], q[1] - p[1]));
      const ux = (q[0] - p[0]) / l;
      const uy = (q[1] - p[1]) / l;
      const x = at[0] + dx;
      const y = at[1] + dy;
      if (i) s += Math.hypot(at[0] - pts[i - 1]![0], at[1] - pts[i - 1]![1]);
      if (i === 0) row(x - ux * e, y - uy * e, -uy, ux, 0, e, false);
      row(x, y, -uy, ux, s, 0, true);
      if (i === n - 1) row(x + ux * e, y + uy * e, -uy, ux, s, e, true);
    }
  }
  private dot(b: Batch, x: number, y: number, r: number, c: pal.RGB, a: number, kind: number, z = 0, w = 0): void {
    if (!b.room(4)) return;
    const k = b.verts;
    const aa = Math.min(0.3, b.uniforms.uniforms.uPx as number / r);
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? 1 : -1;
      const v = i > 1 ? 1 : -1;
      b.data.set([x + u * r, y + v * r, u, v, c[0], c[1], c[2], a, kind, aa, z, w], (k + i) * 12);
    }
    b.verts += 4;
    b.quadIndex(k, k + 1, k + 2, k + 3);
  }

  private drawLines(dt: number, px: number): void {
    const { net } = this.world;
    // widths belong to the zone, so they grow with it while you zoom in
    const u = 1 / this.scaleOf(this.focus);
    const t = this.tubes;
    const z = zone(this.focus);
    const lines = net.lines.filter((l) => l.zone === this.focus);
    if (z.depth > 0 && net.free !== z.id) {
      // the line that comes in from outside
      const on = net.linked.has(gateOf(z.id));
      const top: Pt = z.depth > 1 ? [z.gate[0], z.box[1] - z.box[3] * 0.1] : z.gate;
      if (z.depth > 1) this.tube(t, [top, z.gate], 7 * u, mix(NIGHT, on ? pal.blood(0.18) : DRY, 0.55), 1, 0);
    }
    // the way back to the heart runs beside every line by itself
    const vein = mix(NIGHT, pal.blood(0.05), 0.8);
    for (const l of lines) if (net.flow.get(l.id)) this.tube(t, l.pts, half(l.size, l.zone) * 0.8 * u, vein, 0.9, 0, 6.5 * u, 4.5 * u);
    for (const l of lines) this.tube(t, l.pts, (half(l.size, l.zone) + 2.4) * u, l.id === this.selected ? pal.BONE : CASING, l.id === this.selected ? 1 : 0.9, 1);
    const wide = new Map<string, number>();
    for (const l of lines) {
      const flow = Math.abs(net.flow.get(l.id) ?? 0);
      const full = Math.min(1, flow / CAP[l.size]!);
      const c = net.jams.has(l.id) ? pal.AMBER : flow ? mix(NIGHT, pal.blood(0.19), 0.72 + 0.28 * full) : mix(NIGHT, DRY, 0.75);
      this.tube(t, l.pts, half(l.size, l.zone) * u, c, 1, 0);
      for (const n of [l.a, l.b]) wide.set(n, Math.max(wide.get(n) ?? 0, half(l.size, l.zone)));
      if (!flow) continue;
      // blood cells ride along; a full line is packed and slow, a wide one runs freely
      const f = net.flow.get(l.id)!;
      const gap = (13 - Math.min(6, flow * 0.5)) * u;
      const ph = (((this.phase.get(l.id) ?? Math.random()) + (this.scene.reduced ? 0 : (dt * u * (26 + 40 * full)) / gap)) % 1 + 1) % 1;
      this.phase.set(l.id, ph);
      const pts = f > 0 ? l.pts : [...l.pts].reverse();
      const spread = half(l.size, l.zone) * 0.5 * u;
      let at = ph * gap;
      let k = 0;
      let s = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        while (at <= s + d) {
          const q = (at - s) / Math.max(1e-9, d);
          const off = Math.sin((k + Math.floor((this.time * (26 + 40 * full) * u) / gap) * -1) * 2.4) * spread;
          this.dot(this.cells, a[0] + (b[0] - a[0]) * q - ((b[1] - a[1]) / d) * off, a[1] + (b[1] - a[1]) * q + ((b[0] - a[0]) / d) * off, (2 + half(l.size, l.zone) * 0.14) * u, mix(pal.blood(0.19), [1, 1, 1], 0.6), 0.85, 6);
          at += gap;
          k++;
        }
        s += d;
      }
    }
    for (const [id, j] of Object.entries(net.joins)) {
      if (j.zone !== this.focus) continue;
      const r = ((wide.get(id) ?? 3) + 4.5) * u;
      this.dot(this.glyphs, j.p[0], j.p[1], r / 0.62, this.picked === id ? pal.BONE : net.linked.has(id) ? pal.blood(0.19) : DRY, 1, 5);
    }
    if (this.stroke) {
      const pts = this.stroke.to ? [...this.stroke.pts, this.stroke.to] : this.stroke.pts;
      this.tube(t, pts, 6 * px, CASING, 1, 1);
      this.tube(t, pts, 3.7 * px, pal.blood(0.2), 1, 0);
    }
  }

  private drawMarks(px: number): void {
    const { net } = this.world;
    const g = this.glyphs;
    const ring = (p: Pt, id: string, open: boolean): void => {
      const s = this.share(id);
      const linked = net.linked.has(id);
      const c = s >= 1 ? pal.BONE : linked ? pal.AMBER : DRY;
      this.dot(g, p[0], p[1], ((RING + (open ? 5 : 0)) / 0.86) * px, c, 1, open ? 7 : 1, s, 0);
    };
    if (this.focus === 'body') for (const id of net.parts) ring(zone(id).c, id, false);
    else if (this.focus !== 'body' && net.parts.includes(partOf(this.focus))) for (const p of zone(this.focus).places) ring(p.p, p.id, net.opened.has(p.id));
    const gate = (id: string, p: Pt): void => {
      const on = net.linked.has(id);
      this.dot(g, p[0], p[1], 21 * px, on ? pal.blood(0.19) : [0.62, 0.68, 0.8], 1, 2, 0, !on || net.free === id ? 1 : 0);
    };
    if (this.focus === 'body') {
      for (const id of net.parts) gate(id, zone(id).gate);
      if (net.parts.length && !net.lines.some((l) => l.zone === 'body')) this.dot(g, HEART[0], HEART[1], (30 + 4 * Math.sin(this.time * 4)) * px, pal.BONE, 0.9, 4);
    } else gate(gateOf(this.focus), zone(this.focus).gate);

    if (this.stroke?.to) this.dot(g, this.stroke.to[0], this.stroke.to[1], (34 + 2 * Math.sin(this.time * 12)) * px, pal.BONE, 1, 4);
    else if (!this.stroke && this.hint) {
      const h = this.hint;
      const throb = Math.sin(this.time * 5) * 3;
      if (h.from && h.to) {
        const f = Math.min(1, (this.time % 2.2) / 1.5);
        const q = f * f * (3 - 2 * f);
        const p: Pt = [h.from[0] + (h.to[0] - h.from[0]) * q, h.from[1] + (h.to[1] - h.from[1]) * q];
        for (let i = 0; i < 12; i++) {
          const k = (i / 12) * q;
          this.dot(g, h.from[0] + (h.to[0] - h.from[0]) * k, h.from[1] + (h.to[1] - h.from[1]) * k, 2.6 * px, pal.BONE, 0.8, 6);
        }
        this.dot(g, p[0], p[1], 15 * px, pal.BONE, 0.55, 6);
        this.dot(g, p[0], p[1], 21 * px, pal.BONE, 1, 4);
      }
      if (h.tap) this.dot(g, h.tap[0], h.tap[1], (38 + throb) * px, pal.BONE, 1, 4);
      if (h.line && h.line.id !== this.selected) {
        const p = grip(h.line, this.world);
        this.dot(g, p[0], p[1], (26 + throb) * px, pal.BONE, 1, 4);
      }
    }
  }
}

/** The spot on a line that is easiest to see and touch: as far as possible from everything around it. */
export function grip(l: Line, w: World): Pt {
  const Z = zone(l.zone);
  const near: { p: Pt; r: number }[] = l.zone === 'body'
    ? [{ p: HEART, r: 8 }, ...w.net.parts.flatMap((id) => [{ p: zone(id).gate, r: 0 }, { p: zone(id).c, r: 6 }])]
    : [{ p: Z.gate, r: 0 }, ...Z.places.map((p) => ({ p: p.p, r: Z.r * 0.5 }))];
  for (const j of Object.values(w.net.joins)) if (j.zone === l.zone) near.push({ p: j.p, r: 0 });
  let best = -1e9;
  let out = l.pts[0]!;
  for (let i = 1; i < l.pts.length; i++)
    for (let k = 0; k <= 12; k++) {
      const a = l.pts[i - 1]!;
      const b = l.pts[i]!;
      const p: Pt = [a[0] + ((b[0] - a[0]) * k) / 12, a[1] + ((b[1] - a[1]) * k) / 12];
      const d = Math.min(...near.map((n) => Math.hypot(n.p[0] - p[0], n.p[1] - p[1]) - n.r));
      if (d > best) {
        best = d;
        out = p;
      }
    }
  return out;
}
export const spotOf = (id: string): Pt => (depthOf(id) === 1 ? zone(id).c : place(id).p);
