import type { Design, DVessel, Ports, VesselKind } from '../sim/design';
import { cloneDesign, controls, emptyDesign, nodeAt, touching, vesselCurve } from '../sim/design';
import { crossing, curve, dist, nearest, offset, pathLength, simplify, type Pt } from '../sim/geom';

export type Snap =
  | { type: 'port'; name: string; at: Pt }
  | { type: 'node'; name: string; at: Pt; kind: VesselKind }
  | { type: 'vessel'; id: string; s: number; at: Pt; kind: VesselKind };

export const sameSnap = (a: Snap | null, b: Snap | null): boolean =>
  a === b || (!!a && !!b && a.type === b.type && (a.type === 'vessel' ? a.id === (b as typeof a).id : (a as { name: string }).name === (b as { name: string }).name));

type Role = 'A' | 'V' | 'in' | 'out' | 'a' | 'v';
const role = (s: Snap): Role =>
  s.type !== 'port' ? s.kind : s.name === 'A' ? 'A' : s.name === 'V' ? 'V' : s.name.endsWith('.i') ? 'in' : 'out';

/** Which kind of vessel can run between two places, or why none can. */
export function link(a: Snap, b: Snap): { kind: VesselKind } | { why: string } {
  const r = [role(a), role(b)];
  const has = (x: Role): boolean => r.includes(x);
  if (sameSnap(a, b) && a.type !== 'vessel') return { why: '' };
  if (a.type === 'port' && b.type === 'port' && a.name.split('.')[0] === b.name.split('.')[0]) return { why: 'Blood has to leave the organ first.' };
  const art = has('A') || has('a');
  const ven = has('V') || has('v') || has('out');
  if (art && ven) return { why: has('out') ? 'Arteries arrive at the solid dot of an organ.' : 'Blood has to pass an organ before it goes back.' };
  if (art || (r[0] === 'in' && r[1] === 'in')) return r[0] === 'A' && r[1] === 'A' ? { why: '' } : { kind: 'a' };
  if (has('V') && has('in')) return { why: 'The way back starts at the open dot of an organ.' };
  return r[0] === 'V' && r[1] === 'V' ? { why: '' } : { kind: 'v' };
}

/** The design being edited, with snapping, splitting, merging and unlimited undo. No DOM in here. */
export class Editor {
  design: Design = emptyDesign();
  private past: string[] = [];
  private future: string[] = [];
  lastSize = 5;

  /** Organs that cannot be reached yet. */
  asleep: ReadonlySet<string> = new Set();
  /** Dots that catch a finger from further away, because they are what the player is asked to touch. */
  wanted: ReadonlySet<string> = new Set();
  /** For beginners: every line runs between the heart and an organ, never from organ to organ. */
  simple = false;

  constructor(public ports: Ports) {}

  load(d: Design): void {
    this.design = cloneDesign(d);
    this.past = [];
    this.future = [];
  }
  /** Call before changing the design. */
  mark(): void {
    const s = JSON.stringify(this.design);
    if (this.past[this.past.length - 1] === s) return;
    this.past.push(s);
    if (this.past.length > 400) this.past.shift();
    this.future = [];
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  undo(): boolean {
    const s = this.past.pop();
    if (!s) return false;
    this.future.push(JSON.stringify(this.design));
    this.design = JSON.parse(s) as Design;
    return true;
  }
  redo(): boolean {
    const s = this.future.pop();
    if (!s) return false;
    this.past.push(JSON.stringify(this.design));
    this.design = JSON.parse(s) as Design;
    return true;
  }

  curveOf(v: DVessel): Pt[] {
    return vesselCurve(this.design, this.ports, v);
  }

  /** Everything within reach of p, best first. `reach` is in cm. */
  private candidates(p: Pt, reach: number): { snap: Snap; score: number }[] {
    const out: { snap: Snap; score: number }[] = [];
    for (const [name, at] of Object.entries(this.ports)) {
      if (this.asleep.has(name.split('.')[0]!)) continue;
      const d = dist(p, at);
      const wanted = this.wanted.has(name);
      const r = wanted ? reach * 1.6 : reach;
      if (d < r) out.push({ snap: { type: 'port', name, at }, score: d / r - (wanted ? 0.5 : 0) });
    }
    for (const [name, at] of Object.entries(this.design.nodes)) {
      const d = dist(p, at);
      const v = touching(this.design, name)[0];
      if (v && d < reach * 0.75) out.push({ snap: { type: 'node', name, at, kind: v.kind }, score: d / reach + 0.05 });
    }
    for (const v of this.design.vessels) {
      const c = this.curveOf(v);
      const n = nearest(p, c);
      if (n.d < reach * 0.7) out.push({ snap: { type: 'vessel', id: v.id, s: n.s, at: n.at, kind: v.kind }, score: n.d / reach + 0.3 });
    }
    return out.sort((a, b) => a.score - b.score);
  }

  snapStart(p: Pt, reach: number): Snap | null {
    return this.candidates(p, reach)[0]?.snap ?? null;
  }
  /** What a tap means: vessels and junctions first, because a port has nothing to edit. */
  snapTap(p: Pt, reach: number): Snap | null {
    const all = this.candidates(p, reach);
    const port = all.find((c) => c.snap.type === 'port');
    if (port && dist(p, port.snap.at) < 2.6) return port.snap;
    return (all.find((c) => c.snap.type !== 'port') ?? port)?.snap ?? null;
  }
  /** The rules of `link`, and the stricter ones for beginners. `{red}` and `{purple}` are filled in by the lesson. */
  private link(a: Snap, b: Snap): ReturnType<typeof link> {
    const side = (s: Snap): string => (s.type === 'port' && s.name.includes('.') ? s.name.slice(-1) : '');
    if (this.simple && !sameSnap(a, b) && side(a) && side(b)) {
      return { why: side(a) === 'o' ? 'This line has to end at the big {purple} dot at the heart.' : 'That dot gives no blood. The line has to start at the big {red} dot below the heart.' };
    }
    return link(a, b);
  }
  /** Best place to end a stroke that started at `from`. Only valid targets attract the line. */
  snapEnd(from: Snap, p: Pt, reach: number, travelled: number): Snap | null {
    for (const c of this.candidates(p, reach)) {
      if (!('kind' in this.link(from, c.snap))) continue;
      if (c.snap.type === 'vessel' || c.snap.type === 'node') {
        // do not let a line fall back onto the vessel it just left
        if (from.type === 'vessel' && c.snap.type === 'vessel' && c.snap.id === from.id && (travelled < 14 || Math.abs(c.snap.s - from.s) < 8)) continue;
        if (dist(from.at, c.snap.at) < 5) continue;
        if (from.type !== 'vessel' && travelled < 12) continue;
        if (from.type !== 'vessel' && c.snap.type === 'vessel') {
          const v = this.design.vessels.find((x) => x.id === (c.snap as { id: string }).id)!;
          const name = (from as { name: string }).name;
          // leaving a port along its own vessel: wait until the stroke has clearly moved away
          if ((v.a === name || v.b === name) && travelled < 18) continue;
        }
      }
      return c.snap;
    }
    return null;
  }
  /** Something is near, but the rules forbid it. Returns the reason in plain words. */
  whyNot(from: Snap, p: Pt, reach: number): string {
    for (const c of this.candidates(p, reach)) {
      if (c.snap.type !== 'port') continue;
      const l = this.link(from, c.snap);
      if ('why' in l && l.why) return l.why;
    }
    return '';
  }

  /** Turn a snap into a node name, splitting a vessel when needed. */
  private anchor(s: Snap): string {
    if (s.type !== 'vessel') return s.name;
    const d = this.design;
    const v = d.vessels.find((x) => x.id === s.id)!;
    const line = this.curveOf(v);
    const total = pathLength(line);
    // close to an end: use what is already there instead of leaving a stub
    const near = Math.min(4, total * 0.3);
    if (s.s < near) return v.a;
    if (s.s > total - near) return v.b;
    const name = 'j' + d.next++;
    d.nodes[name] = s.at;
    const n = nearest(s.at, line);
    const head = simplify([...line.slice(0, n.i + 1), s.at], 0.5).slice(1, -1);
    const tail = simplify([s.at, ...line.slice(n.i + 1)], 0.5).slice(1, -1);
    const at = d.vessels.indexOf(v);
    d.vessels.splice(at, 1,
      { ...v, b: name, pts: head },
      { id: 'v' + d.next++, a: name, b: v.b, kind: v.kind, size: v.size, pts: tail });
    return name;
  }

  /** Add a finished stroke. Returns the new vessel, or null when nothing was added. */
  add(from: Snap, to: Snap, raw: Pt[], size = this.lastSize): DVessel | null {
    const l = link(from, to);
    if (!('kind' in l)) return null;
    this.mark();
    let a = this.anchor(from);
    // the first split may have renamed the vessel the stroke ends on
    let end = to;
    if (to.type === 'vessel' && from.type === 'vessel') {
      const c = this.candidates(to.at, 3).find((x) => x.snap.type === 'vessel' || x.snap.type === 'node');
      if (c) end = c.snap;
    }
    let b = this.anchor(end);
    if (a === b) {
      this.undo();
      this.future = [];
      return null;
    }
    let mid = simplify([from.at, ...raw, to.at], 0.9).slice(1, -1);
    // store along the blood stream
    const backwards = (s: Snap): boolean => s.type === 'port' && (l.kind === 'a' ? s.name.endsWith('.i') : s.name === 'V' || s.name.endsWith('.i'));
    if (backwards(from) || (to.type === 'port' && (to.name === 'A' || to.name.endsWith('.o')))) {
      [a, b] = [b, a];
      mid = mid.slice().reverse();
    }
    const v: DVessel = { id: 'v' + this.design.next++, a, b, kind: l.kind, size, pts: mid };
    this.design.vessels.push(v);
    this.lastSize = size;
    return v;
  }

  remove(id: string): void {
    this.mark();
    const d = this.design;
    const v = d.vessels.find((x) => x.id === id);
    if (!v) return;
    d.vessels = d.vessels.filter((x) => x !== v);
    this.tidy([v.a, v.b]);
  }
  /** Drop loose junctions and join two equal halves again. */
  private tidy(names: string[]): void {
    const d = this.design;
    for (const n of names) {
      if (!(n in d.nodes)) continue;
      const t = touching(d, n);
      if (t.length === 0) delete d.nodes[n];
      if (t.length === 2 && t[0]!.size === t[1]!.size && t[0]!.kind === t[1]!.kind) {
        const [p, q] = t as [DVessel, DVessel];
        const start = p.a === n ? p.b : p.a;
        const stop = q.a === n ? q.b : q.a;
        if (start === stop) continue;
        const first = p.b === n ? p.pts : p.pts.slice().reverse();
        const last = q.a === n ? q.pts : q.pts.slice().reverse();
        const pts = [...first, d.nodes[n]!, ...last];
        const flip = p.a === n;
        Object.assign(p, flip ? { a: stop, b: start, pts: pts.reverse() } : { a: start, b: stop, pts });
        d.vessels = d.vessels.filter((x) => x !== q);
        delete d.nodes[n];
      }
    }
  }

  resize(id: string, size: number): void {
    const v = this.design.vessels.find((x) => x.id === id);
    if (v) v.size = size;
  }

  /** Move a junction; the attached vessels follow, most near the junction. */
  moveNode(name: string, to: Pt): void {
    const d = this.design;
    const from = d.nodes[name];
    if (!from) return;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    for (const v of touching(d, name)) {
      const c = controls(d, this.ports, v);
      const total = pathLength(c) || 1;
      let s = 0;
      v.pts = v.pts.map((p, i) => {
        s += dist(c[i]!, p);
        const w = v.a === name ? 1 - s / total : s / total;
        return [p[0] + dx * w, p[1] + dy * w];
      });
    }
    d.nodes[name] = to;
  }
  /** Bend a vessel by its middle. `grip` is the distance along the vessel that was grabbed. */
  bend(v: DVessel, base: Pt[], grip: number, by: Pt): void {
    const pts: Pt[] = [];
    let s = 0;
    const total = pathLength(base);
    const reach = Math.min(26, total * 0.45);
    for (let i = 1; i < base.length - 1; i++) {
      s += dist(base[i - 1]!, base[i]!);
      const ends = Math.min(1, s / 6, (total - s) / 6);
      const w = Math.exp(-(((s - grip) / reach) ** 2) * 2) * ends;
      if (i % 3 === 0) pts.push([base[i]![0] + by[0] * w, base[i]![1] + by[1] * w]);
    }
    v.pts = simplify([base[0]!, ...pts, base[base.length - 1]!], 0.35).slice(1, -1);
  }

  /** The route from the aorta to a node along arteries, as one line. */
  private route(to: string): Pt[] | null {
    const d = this.design;
    const best = new Map<string, { l: number; line: Pt[] }>([['A', { l: 0, line: [nodeAt(d, this.ports, 'A')] }]]);
    for (let k = 0; k <= d.vessels.length; k++)
      for (const v of d.vessels) {
        if (v.kind !== 'a') continue;
        const c = this.curveOf(v);
        const len = pathLength(c);
        for (const [a, b, line] of [[v.a, v.b, c], [v.b, v.a, c.slice().reverse()]] as const) {
          const f = best.get(a);
          if (f && f.l + len < (best.get(b)?.l ?? Infinity) - 1e-6) best.set(b, { l: f.l + len, line: [...f.line, ...line.slice(1)] });
        }
      }
    return best.get(to)?.line ?? null;
  }

  /**
   * Auto-return: a vein that follows the artery home on the side of the outlet, and joins an
   * existing vein where it comes close to one.
   */
  proposeReturn(organ: string): { from: Snap; to: Snap; pts: Pt[]; line: Pt[]; size: number } | null {
    const out = organ + '.o';
    const start = this.ports[out];
    const inlet = this.ports[organ + '.i'];
    if (!start || !inlet || touching(this.design, out).length) return null;
    const route = this.route(organ + '.i');
    if (!route) return null;
    const home = route.slice().reverse();
    const cava = this.ports.V!;
    const from: Snap = { type: 'port', name: out, at: start };
    const mid: Pt = [(start[0] + inlet[0]) / 2, (start[1] + inlet[1]) / 2];
    const reach = dist(start, inlet) / 2;
    const away: Pt = [(start[0] - mid[0]) / reach, (start[1] - mid[1]) / reach];
    const up = Math.sign(cava[1] - start[1]) || 1;
    // candidates: beside the artery on either side, and free arcs on the outlet's own side
    const lines = [-5, 5].map((o) => this.trimReturn(offset(home, o), start, cava));
    for (const w of [3, 8]) {
      const k = Math.min(1, Math.abs(cava[1] - start[1]) / 40);
      lines.push(curve([start, [start[0] + away[0] * w * 0.6, start[1] + away[1] * 2 + up * 9 * k], [start[0] * 0.72 + cava[0] * 0.28 + away[0] * w * 0.4, start[1] + (cava[1] - start[1]) * 0.45], [cava[0] + Math.sign(start[0] - cava[0]) * 2, cava[1] - up * 11 * k], cava]));
    }
    // rather walk around organs and other vessels than across them
    const rings = Object.keys(this.ports).filter((k) => k.endsWith('.i')).map((k) => [this.ports[k]!, this.ports[k.slice(0, -1) + 'o']!] as const);
    const others = this.design.vessels.map((v) => this.curveOf(v));
    const cost = (l: Pt[]): number => {
      const c = curve(l, 3);
      const over = c.slice(2).filter((q) => rings.some(([i, o]) => dist(q, [(i[0] + o[0]) / 2, (i[1] + o[1]) / 2]) < dist(i, o) * 0.44)).length;
      let cross = 0;
      for (const o of others) for (let i = 1; i < c.length; i++) for (let j = 1; j < o.length; j++) if (crossing(c[i - 1]!, c[i]!, o[j - 1]!, o[j]!)) cross++;
      return pathLength(c) + 45 * over + 14 * cross;
    };
    const line = lines.reduce((p, q) => (cost(q) < cost(p) ? q : p));
    const feeder = this.design.vessels.find((v) => v.b === organ + '.i' || v.a === organ + '.i');
    const size = feeder?.size ?? this.lastSize;
    // join a vein that is already going home
    let s = 0;
    for (let i = 1; i < line.length; i++) {
      s += dist(line[i - 1]!, line[i]!);
      if (s < 14) continue;
      for (const v of this.design.vessels) {
        if (v.kind !== 'v') continue;
        const n = nearest(line[i]!, this.curveOf(v));
        if (n.d < 5.5 && dist(n.at, cava) > 9) {
          const to: Snap = { type: 'vessel', id: v.id, s: n.s, at: n.at, kind: 'v' };
          const pts = line.slice(1, i);
          return { from, to, pts, line: curve(simplify([start, ...pts, n.at], 1.6)), size };
        }
      }
    }
    return { from, to: { type: 'port', name: 'V', at: cava }, pts: line.slice(1, -1), line: curve(simplify(line, 1.6)), size };
  }
  private trimReturn(line: Pt[], start: Pt, cava: Pt): Pt[] {
    // begin where the shifted line is clear of the organ and end before the ports of the heart
    let i = 0;
    while (i < line.length - 2 && (dist(line[i]!, start) < 7 || line[i]![1] > start[1] + 3) && pathLength(line.slice(0, i + 1)) < 24) i++;
    let j = line.length - 1;
    while (j > i + 1 && dist(line[j]!, cava) < 9) j--;
    return [start, ...simplify(line.slice(i, j + 1), 1.4), cava];
  }
}
