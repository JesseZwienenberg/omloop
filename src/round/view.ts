import 'pixi.js/unsafe-eval';
import { Application, Container } from 'pixi.js';
import { BodyView } from '../render/body';
import { glyphBatch, organBatch, ribbonBatch, type Batch } from '../render/mesh';
import * as pal from '../render/palette';
import { Warp } from '../render/pose';
import type { Pt } from '../sim/geom';
import type { Body } from './bodies';
import type { Cargo, Line, Net, Node } from './net';
import type { Round } from './sim';
import { jobOf } from './inside';
import { RX, RY } from './space';

const NIGHT: pal.RGB = [0.07, 0.09, 0.16];
const CASING: pal.RGB = [0.02, 0.03, 0.06];
const mix = (a: pal.RGB, b: pal.RGB, k: number): pal.RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const still = new Warp();

export class RoundView {
  readonly app = new Application();
  private readonly root = new Container();
  private bodyView!: BodyView;
  private organs!: Batch;
  private tubes!: Batch;
  private cells!: Batch;
  private glyphs!: Batch;
  private front!: Batch;
  cam = { x: 0, y: 90, k: 3 };
  /** Set by two fingers; until the next new organ the camera leaves you alone. */
  free = false;
  /** Room for what lies over the picture; the picture moves over gently when it changes. */
  inset = { top: 92, bottom: 104 };
  private room = { top: 92, bottom: 104 };
  time = 0;
  round: Round | null = null;
  body!: Body;
  /** What fills the screen: the body, or the inside of one organ. */
  focus = 'body';
  /** Pinching far enough goes into an organ, or back out. */
  onDive: ((id: string) => void) | null = null;
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  selected: Line | null = null;
  /** The way to the organ you asked about. */
  route: { lines: Set<Line>; slow: Node | null } | null = null;
  /** What a tap would land on: lines, stops or junctions light up. */
  aim: 'wide' | 'heart' | null = null;
  stroke: { pts: Pt[]; to: Pt | null; ok: boolean } | null = null;
  hint: { from: Pt; to: Pt } | null = null;
  look: Pt | null = null;
  /** 0..1 while the round is played back. */
  replay: number | null = null;
  private thump = 0;
  private beats = 0;
  onBeat: (() => void) | null = null;
  onFrame: ((dt: number) => void) | null = null;

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({ preference: 'webgl', backgroundAlpha: 0, antialias: false, autoDensity: true, resizeTo: host, resolution: Math.min(devicePixelRatio || 1, 2.5), powerPreference: 'high-performance' });
    host.appendChild(this.app.canvas);
    this.bodyView = new BodyView(this.app.renderer);
    this.organs = organBatch(200);
    this.tubes = ribbonBatch(24000);
    this.cells = glyphBatch(2400);
    this.glyphs = glyphBatch(4800);
    this.front = organBatch(60);
    this.root.addChild(this.bodyView.mesh, this.organs.mesh, this.tubes.mesh, this.cells.mesh, this.front.mesh, this.glyphs.mesh);
    this.app.stage.addChild(this.root);
    this.app.ticker.add((t) => this.frame(Math.min(0.1, t.deltaMS / 1000)));
  }
  show(body: Body, round: Round | null): void {
    this.body = body;
    this.round = round;
    this.free = false;
    this.focus = 'body';
    this.look = null;
    this.replay = null;
    this.selected = null;
    this.route = null;
    this.stroke = null;
    this.hint = null;
    this.bodyView.show('walk', 3.2 * this.app.renderer.resolution);
    this.bodyView.bend(still);
    this.room = { ...this.inset };
    Object.assign(this.cam, this.goal());
  }
  get net(): Net | null {
    const r = this.round;
    return r ? (this.focus === 'body' ? r.body : (r.inside.get(this.focus) ?? r.body)) : null;
  }
  /** Go into an organ, or back to the body. */
  dive(id: string): void {
    if (id === this.focus) return;
    const inward = id !== 'body';
    const from = this.round?.body.nodes.get(inward ? id : this.focus)?.p ?? [0, 90];
    this.focus = id;
    this.free = false;
    this.selected = null;
    this.route = null;
    this.stroke = null;
    const g = this.goal();
    // grow out of the organ you tapped, or shrink back into it
    this.cam = inward ? { x: 0, y: 0, k: g.k * 0.4 } : { x: from[0], y: from[1], k: g.k * 2.6 };
    if (this.reduced) this.cam = g;
    else this.root.alpha = 0;
  }
  get w(): number { return this.app.screen.width; }
  get h(): number { return this.app.screen.height; }
  private goal(): { x: number; y: number; k: number } {
    const r = this.round;
    const H = this.h - this.room.top - this.room.bottom;
    let [x, y, w, h] = this.body.view;
    if (this.focus !== 'body') [x, y, w, h] = [-RX - 5, -RY - 3, RX * 2 + 10, RY * 2 + 6];
    else if (r && !r.over) {
      const ps = [...r.body.nodes.values()].map((n) => n.p);
      const y0 = Math.min(...ps.map((p) => p[1])) - 13;
      const y1 = Math.max(...ps.map((p) => p[1])) + 13;
      const hw = Math.max(26, ...ps.map((p) => Math.abs(p[0]) + 10));
      [x, y, w, h] = [-hw, y0, hw * 2, y1 - y0];
    }
    const k = Math.min(this.w / w, H / h, this.focus === 'body' ? 6 : 9);
    if (this.look) return { x: this.look[0], y: this.look[1], k: Math.min(7, k * 1.8) };
    return { x: x + w / 2, y: y + h / 2, k };
  }
  private get mid(): Pt { return [this.w / 2, (this.room.top + this.h - this.room.bottom) / 2]; }
  toWorld(x: number, y: number): Pt {
    const m = this.mid;
    return [(x - m[0]) / this.cam.k + this.cam.x, (y - m[1]) / this.cam.k + this.cam.y];
  }
  toScreen(p: Pt): Pt {
    const m = this.mid;
    return [(p[0] - this.cam.x) * this.cam.k + m[0], (p[1] - this.cam.y) * this.cam.k + m[1]];
  }
  pinch(dx: number, dy: number, f: number, x: number, y: number): void {
    this.free = true;
    const a = this.toWorld(x, y);
    const g = this.goal();
    this.cam.k = Math.min(Math.max(11, g.k * 1.6), Math.max(g.k * 0.6, this.cam.k * f));
    const b = this.toWorld(x, y);
    const [cx, cy] = this.focus === 'body' ? [0, 90] : [0, 0];
    this.cam.x = Math.max(cx - 60, Math.min(cx + 60, this.cam.x + a[0] - b[0] - dx / this.cam.k));
    this.cam.y = Math.max(cy - 90, Math.min(cy + 90, this.cam.y + a[1] - b[1] - dy / this.cam.k));
    if (this.focus !== 'body') {
      if (f < 1 && this.cam.k < g.k * 0.72) this.onDive?.('body');
    } else if (f > 1 && this.cam.k > 9 && this.round) {
      const at = this.toWorld(x, y);
      for (const id of this.round.inside.keys()) {
        const p = this.round.body.nodes.get(id)!.p;
        if (Math.hypot(p[0] - at[0], p[1] - at[1]) * this.cam.k < 70) return this.onDive?.(id);
      }
    }
  }
  /** Size of marks on the screen: a little larger when the camera is close. */
  get mark(): number { return this.focus === 'body' ? Math.min(1.5, Math.max(0.92, this.cam.k / 3.3)) : 1.4 * Math.min(1, this.cam.k / this.goal().k); }
  colour(c: Cargo): pal.RGB {
    return c === 'sugar' ? pal.GOLD : pal.blood(0.19);
  }

  private frame(dt: number): void {
    this.time += dt;
    this.onFrame?.(dt);
    const r = this.round;
    if (!this.body) return;
    const racing = !!r && r.racing > 0;
    const before = Math.floor(this.beats);
    this.beats += dt * (racing ? 2.6 : r?.phase === 'plan' ? 0.85 : 1.15);
    if (Math.floor(this.beats) !== before) {
      this.thump = 1;
      this.onBeat?.();
    }
    this.thump = Math.max(0, this.thump - dt * 5);
    const settle = this.reduced ? 1 : 1 - Math.exp(-dt * 7);
    this.room.top += (this.inset.top - this.room.top) * settle;
    this.room.bottom += (this.inset.bottom - this.room.bottom) * settle;
    if (!this.free) {
      const g = this.goal();
      const e = this.reduced ? 1 : 1 - Math.exp(-dt * (this.look ? 3 : this.route ? 7 : 2.4));
      this.cam.x += (g.x - this.cam.x) * e;
      this.cam.y += (g.y - this.cam.y) * e;
      this.cam.k *= Math.pow(g.k / this.cam.k, e);
    }
    this.root.alpha += (1 - this.root.alpha) * Math.min(1, dt * 7);
    this.bodyView.mesh.visible = this.focus === 'body';
    const m = this.mid;
    this.root.scale.set(this.cam.k);
    this.root.position.set(m[0] - this.cam.x * this.cam.k, m[1] - this.cam.y * this.cam.k);
    const px = 1 / this.cam.k;
    const all = [this.organs, this.tubes, this.cells, this.front, this.glyphs];
    for (const b of all) {
      b.uniforms.uniforms.uTime = this.time % 1000;
      b.uniforms.uniforms.uPx = px / this.app.renderer.resolution;
      b.uniforms.update();
      b.begin();
    }
    this.bodyView.mesh.alpha += ((r?.phase === 'plan' && !r.over ? 0.72 : 1) - this.bodyView.mesh.alpha) * Math.min(1, dt * 2);
    if (this.focus === 'body') this.drawBody();
    else if (r) this.drawRoom(r);
    const net = this.net;
    if (r && this.replay !== null) this.drawReplay(r, px);
    else if (r && net) {
      this.drawLines(r, net, px);
      this.drawCells(net, px);
      this.drawNodes(r, net, px);
      this.drawPen(px);
    }
    for (const b of all) b.end();
  }

  // ---------------------------------------------------------------- the body

  private shape(b: Batch, type: number, x: number, y: number, hw: number, hh: number, rot: number, sat: number, work: number, alpha = 1, phase = 0, tint?: pal.RGB): void {
    if (!b.room(4)) return;
    const col = tint ?? mix([0.72, 0.8, 0.95], pal.blood(0.05 + 0.15 * sat), 0.25 + 0.5 * sat);
    const [c, s, k] = [Math.cos(rot), Math.sin(rot), b.verts];
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? 1.25 : -1.25;
      const v = i > 1 ? 1.25 : -1.25;
      b.data.set([x + u * hw * c - v * hh * s, y + u * hw * s + v * hh * c, u, v, col[0], col[1], col[2], alpha, type, this.reduced ? work * 0.3 : work, x, phase], (k + i) * 12);
    }
    b.verts += 4;
    b.quadIndex(k, k + 1, k + 2, k + 3);
  }
  private drawBody(): void {
    const r = this.round;
    const on = (id: string): number => {
      const n = r?.body.nodes.get(id);
      return n ? 0.2 + 0.8 * r!.body.level(n, r!.body.short(n)) : 0;
    };
    const work = (id: string): number => {
      const n = r?.body.nodes.get(id);
      return n ? 0.2 + 0.7 * Math.max(0, 1 - (r!.t - n.fed) / 1.2) + (r!.phase === 'day' && n.site ? (r!.factor(n.site) - 1) * 0.15 : 0) : 0.05;
    };
    const o = this.organs;
    this.shape(o, 6, 0, 45, 15.5, 15, 0, 0.1, 0.3, 0.6, 0.5 + 0.5 * Math.sin(this.time * 1.3));
    for (const s of [-1, 1]) {
      this.shape(o, 0, s * 10.8, 113, 8.2, 18, s * -0.07, on('thigh' + s), work('thigh' + s));
      this.shape(o, 0, s * 13.9, 151, 5.2, 12.5, s * 0.02, on('calf' + s), work('calf' + s), 0.85);
      this.shape(o, 0, s * 22.8, 51, 5, 15.5, s * -0.31, on('elbow' + s), work('elbow' + s));
      this.shape(o, 0, s * 30, 75, 3.8, 12.5, s * -0.27, on('hand' + s), work('hand' + s), 0.85);
    }
    this.shape(o, 1, 0, 10.5, 7, 6.8, 0, on('brain'), work('brain') + 0.1);
    this.shape(o, 3, -7.4, 67, 9, 6.6, 0, on('liver'), work('liver'));
    this.shape(o, 2, 0, 89.5, 9.6, 7.8, 0, on('gut'), work('gut'));
  }

  /** Inside an organ, the organ itself is the room. */
  private drawRoom(r: Round): void {
    const kind = { air: 5, sugar: 2, foresight: 1, thrift: 3, vessel: 2, energy: 0 }[jobOf(this.focus)];
    const host = r.body.nodes.get(this.focus)!;
    const full = host.kind === 'organ' ? r.body.level(host, r.body.short(host)) : 1;
    const [w, h] = kind === 0 ? [44, 40] : kind === 5 ? [41, 47] : [35, 48];
    for (let i = 0; i < 2; i++) this.shape(this.organs, kind, 0, kind === 5 ? 2 : 0, w, h, 0, 0.2 + 0.6 * full, 0.25 + 0.15 * this.thump, 0.8, this.thump * 0.3);
  }

  // ---------------------------------------------------------------- building blocks

  private tube(pts: Pt[], r: number, c: pal.RGB, alpha: number, flat: number): void {
    const b = this.tubes;
    const n = pts.length;
    if (n < 2 || !b.room(n * 2 + 4)) return;
    const D = b.data;
    const e = r + 1.6 / this.cam.k + r * 0.15;
    const row = (x: number, y: number, nx: number, ny: number, cap: number, link: boolean): void => {
      for (let side = -1; side <= 1; side += 2) {
        const o = b.verts * 13;
        D[o] = x + nx * e * side; D[o + 1] = y + ny * e * side; D[o + 2] = e * side; D[o + 3] = 0;
        D[o + 4] = c[0]; D[o + 5] = c[1]; D[o + 6] = c[2]; D[o + 7] = alpha;
        D[o + 8] = r; D[o + 9] = 0; D[o + 10] = 0; D[o + 11] = flat; D[o + 12] = cap;
        b.verts++;
      }
      const k = b.verts;
      if (link) b.quadIndex(k - 4, k - 3, k - 2, k - 1);
    };
    for (let i = 0; i < n; i++) {
      const p = pts[Math.max(0, i - 1)]!;
      const q = pts[Math.min(n - 1, i + 1)]!;
      const at = pts[i]!;
      const l = Math.max(1e-9, Math.hypot(q[0] - p[0], q[1] - p[1]));
      const ux = (q[0] - p[0]) / l;
      const uy = (q[1] - p[1]) / l;
      if (i === 0) row(at[0] - ux * e, at[1] - uy * e, -uy, ux, e, false);
      row(at[0], at[1], -uy, ux, 0, true);
      if (i === n - 1) row(at[0] + ux * e, at[1] + uy * e, -uy, ux, e, true);
    }
  }
  private dot(b: Batch, x: number, y: number, r: number, c: pal.RGB, a: number, kind: number, z = 0, w = 0): void {
    if (!b.room(4)) return;
    const k = b.verts;
    const aa = Math.min(0.3, (b.uniforms.uniforms.uPx as number) / r);
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? 1 : -1;
      const v = i > 1 ? 1 : -1;
      b.data.set([x + u * r, y + v * r, u, v, c[0], c[1], c[2], a, kind, aa, z, w], (k + i) * 12);
    }
    b.verts += 4;
    b.quadIndex(k, k + 1, k + 2, k + 3);
  }
  private half(l: { wide: unknown }): number { return (l.wide ? 9 : 5.4) * this.mark; }

  // ---------------------------------------------------------------- the network

  private drawLines(r: Round, net: Net, px: number): void {
    const lines = [...net.lines.values()];
    const aim = this.aim !== null && Math.sin(this.time * 6) > -0.3;
    for (const l of lines) this.tube(l.pts, (this.half(l) + 2.6) * px, l === this.selected || this.route?.lines.has(l) || (aim && !(this.aim === 'wide' && l.wide)) ? pal.BONE : CASING, 1, 1);
    for (const l of lines) {
      const crowd = Math.min(1, l.busy / 9);
      const base = mix(NIGHT, [0.62, 0.17, 0.2], r.phase === 'plan' ? 0.72 : 0.85);
      this.tube(l.pts, this.half(l) * px, mix(base, pal.AMBER, crowd * 0.75), 1, 0);
      if (l.clot) {
        const p = along(l.pts, l.len / 2);
        const q = 0.4 + 0.6 * Math.min(1, l.clot / 4);
        const wob = l.clot < 4 ? 1 + 0.12 * Math.sin(this.time * 16) : 1;
        this.dot(this.glyphs, p.x, p.y, (15 * q * wob * this.mark * px) / 0.75, CASING, 1, 6);
        this.dot(this.glyphs, p.x, p.y, (11 * q * wob * this.mark * px) / 0.75, [0.42, 0.06, 0.14], 1, 6);
        this.dot(this.glyphs, p.x, p.y, 21 * this.mark * px, pal.ALARM, 0.8, 4);
      }
    }
    for (const n of net.nodes.values()) {
      if (n.kind !== 'join') continue;
      const wide = Math.max(...net.linesOf(n.id).map((l) => this.half(l)), 5);
      this.dot(this.cells, n.p[0], n.p[1], ((wide + 2.6) / 0.5) * px, CASING, 1, 5);
      this.dot(this.cells, n.p[0], n.p[1], ((wide + 1) / 0.62) * px, this.aim === 'heart' ? pal.BONE : [0.5, 0.2, 0.26], 1, 5);
    }
  }
  private drawCells(net: Net, px: number): void {
    const empty: pal.RGB = [0.55, 0.42, 0.82];
    for (const c of net.cells) {
      const l = c.line;
      const p = along(l.pts, c.dir > 0 ? c.s : l.len - c.s);
      // full cells keep to one side, empty ones come back on the other
      const off = this.half(l) * 0.42 * px * c.dir;
      const x = p.x - p.uy * off;
      const y = p.y + p.ux * off;
      const col = c.full ? mix(this.colour(c.cargo), [1, 1, 1], 0.25) : empty;
      const s = (c.full ? 3.6 : 2.5) * this.mark * px;
      if (c.full && c.cargo === 'sugar') this.dot(this.cells, x, y, s / 0.62, col, 1, 8);
      else this.dot(this.cells, x, y, s / 0.75, col, c.full ? 1 : 0.9, 6);
    }
  }
  private drawNodes(r: Round, net: Net, px: number): void {
    const g = this.glyphs;
    const u = this.mark * px;
    const sq = this.thump * this.thump;
    for (const n of net.nodes.values()) {
      const [x, y] = n.p;
      // orange always means the same: cells wait in line here
      if (n.queue > 2.2 || this.route?.slow === n) {
        const f = this.reduced ? 0.3 : (this.time * 0.9) % 1;
        const R = (n.kind === 'source' ? 25 : n.kind === 'join' ? 15 : 22) * u;
        this.dot(g, x, y, R, pal.AMBER, 1, 4);
        this.dot(g, x, y, R * (1 + f * 0.5), pal.AMBER, 1 - f, 4);
      }
      if (n.kind === 'source' && net.host) {
        // the way in: what the organ itself holds
        const c = n.cargo!;
        const R = 19 * u;
        this.dot(g, x, y, R * 1.14, CASING, 1, 9, 0, -1);
        this.dot(g, x, y, R, net.supply(c) ? pal.BONE : pal.AMBER, 1, 9, net.level(net.host, c), c === 'sugar' ? -2 : -1);
        this.dot(g, x, y, R * 1.3, this.colour(c), 0.8, 4);
        if (!net.linesOf(n.id).length) this.beckon(x, y, R * 1.4);
        continue;
      }
      if (n.kind === 'source') {
        const air = n.cargo === 'air';
        const R = (n.id === 'heart0' ? 21 : 17) * u;
        this.dot(this.cells, x, y, (R * 1.02) / 0.75, CASING, 0.95, 6);
        this.dot(this.cells, x, y, (R * 0.86) / 0.75, mix(NIGHT, this.colour(n.cargo!), 0.22), 1, 6);
        this.shape(this.front, air ? 5 : 2, x, y + (air ? R * 0.05 : 0), R * 0.92, R * 0.98, 0, 1, 1 + 0.4 * sq, 1, air ? sq : 0, mix(this.colour(n.cargo!), [1, 1, 1], 0.12));
        if (!net.linesOf(n.id).length) this.beckon(x, y, R * 1.3);
        if (net === r.body) this.pips(r, n, R + 8 * u, u);
        continue;
      }
      if (n.kind !== 'organ') continue;
      const age = r.t - n.born;
      const pop = this.reduced || r.phase === 'plan' || age > 0.6 ? 1 : age <= 0 ? 0.01 : 1 + Math.sin(age * 9) * Math.exp(-age * 6) * 0.9;
      const R = 14.5 * u * pop;
      const shake = n.alarm > 0 && !this.reduced ? Math.sin(this.time * 40) * 1.5 * px : 0;
      const low = net.level(n, net.short(n));
      const glad = Math.max(0, 1 - (r.t - n.fed) / 0.5);
      // the organ is a tank: you see it run empty and fill up
      const rim = n.alarm > 0 ? pal.ALARM : low < 0.3 ? pal.AMBER : pal.BONE;
      this.dot(g, x + shake, y, R * 1.14, CASING, 1, 9, 0, -1);
      const only = !net.uses(n, 'air');
      this.dot(g, x + shake, y, R * (1 + glad * 0.08), rim, 1, 9, net.level(n, only ? 'sugar' : 'air'), only ? -2 : net.uses(n, 'sugar') ? net.level(n, 'sugar') : -1);
      if (net === r.body) this.pips(r, n, R + 7 * u, u);
      if (n.alarm > 0 && net === r.body) {
        this.dot(g, x, y, 23 * u, pal.ALARM, 0.25, 4);
        this.dot(g, x, y, (23 * u) / 0.96, pal.ALARM, 1, 7, n.alarm, 0.4);
      }
      if (!net.linesOf(n.id).length) this.beckon(x, y, 26 * u);
    }
  }
  /** An opened organ wears a dot for each of its parts; a red one is dry. */
  private pips(r: Round, n: Node, up: number, u: number): void {
    const inner = r.inside.get(n.id);
    if (!inner) return;
    const parts = inner.organs;
    parts.forEach((p, i) => {
      const a = -Math.PI / 2 + (i - (parts.length - 1) / 2) * 0.42;
      const c = inner.linesOf(p.id).length && inner.level(p, inner.short(p)) > 0 ? pal.BONE : pal.ALARM;
      const [x, y] = [n.p[0] + Math.cos(a) * up, n.p[1] + Math.sin(a) * up];
      this.dot(this.glyphs, x, y, (4.6 * u) / 0.75, CASING, 1, 6);
      this.dot(this.glyphs, x, y, (3 * u) / 0.75, c, 1, 6);
    });
  }
  private beckon(x: number, y: number, r: number): void {
    const f = this.reduced ? 0.4 : (this.time * 0.8) % 1;
    this.dot(this.glyphs, x, y, r * (0.8 + f * 0.7), pal.BONE, 0.9 * (1 - f), 4);
  }
  private drawPen(px: number): void {
    const s = this.stroke;
    if (s) {
      const pts = s.to ? [...s.pts, s.to] : s.pts;
      const c = s.ok ? pal.BONE : pal.ALARM;
      this.tube(pts, 6 * px, CASING, 1, 1);
      this.tube(pts, 3.6 * px, c, 1, 1);
      if (s.to) this.dot(this.glyphs, s.to[0], s.to[1], (30 + 2 * Math.sin(this.time * 12)) * px, c, 1, 4);
    } else if (this.hint) {
      const { from, to } = this.hint;
      const f = Math.min(1, (this.time % 2.2) / 1.5);
      const q = f * f * (3 - 2 * f);
      for (let i = 0; i <= 12; i++) {
        const k = (i / 12) * q;
        this.dot(this.glyphs, from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, 2.8 * px, pal.BONE, 0.9, 6);
      }
      this.dot(this.glyphs, from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q, 18 * px, pal.BONE, 0.6, 6);
    }
  }
  private drawReplay(r: Round, px: number): void {
    const t = this.replay! * r.t;
    let at = r.history[0];
    for (const h of r.history) if (h.t <= t) at = h;
    if (!at) return;
    const c = this.colour('air');
    for (const l of at.lines) this.tube(l.pts, (this.half(l) + 2) * px, CASING, 1, 1);
    for (const l of at.lines) this.tube(l.pts, this.half(l) * px, c, 1, 0);
    for (const n of r.body.nodes.values()) if (n.kind !== 'join' && n.born <= t + 0.1) this.dot(this.glyphs, n.p[0], n.p[1], (n.kind === 'source' ? 15 : 10) * this.mark * px, n === r.over && this.replay! > 0.97 ? pal.ALARM : pal.BONE, 1, 6);
  }
}

export function along(pts: Pt[], s: number): { x: number; y: number; ux: number; uy: number } {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= d || i === pts.length - 1) {
      const k = d ? Math.min(1, s / d) : 0;
      return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, ux: d ? (b[0] - a[0]) / d : 1, uy: d ? (b[1] - a[1]) / d : 0 };
    }
    s -= d;
  }
  return { x: pts[0]![0], y: pts[0]![1], ux: 1, uy: 0 };
}
export type { Node };
