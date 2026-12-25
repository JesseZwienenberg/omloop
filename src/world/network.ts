import { dist, pathLength, segDist, type Pt } from '../sim/geom';
import { depthOf, gateOf, HEART, parentOf, partOf, place, zone, type Place } from './places';

/** What a line of each size can carry. Twice as thick carries much more than twice as much. */
export const CAP = [0, 3, 7, 12, 18, 26, 36, 48, 62, 80, 105, 135, 170];
/** Blood is handed out in halves. */
const Q = 2;

export interface Line {
  id: string;
  a: string;
  b: string;
  pts: Pt[];
  zone: string;
  size: number;
}
export interface Join {
  p: Pt;
  zone: string;
}
export interface NetData {
  joins: Record<string, Join>;
  lines: Line[];
  next: number;
}

/**
 * One network for the whole body, and the rules of the game: a line carries at most CAP[size], and blood is
 * shared fairly. Everyone gets a little in turn until the lines, or the heart, are full.
 */
export class Network {
  joins: Record<string, Join> = {};
  lines: Line[] = [];
  private next = 1;
  /** Parts that are awake, and organs that were opened. */
  parts: string[] = [];
  opened = new Set<string>();
  /** The first lesson feeds this part without a heart. */
  free: string | null = null;
  heart = Infinity;
  /** How much harder each part works than at rest. */
  work: Record<string, number> = {};

  flow = new Map<string, number>();
  got = new Map<string, number>();
  /** Why a place comes up short: not connected, the heart is at its limit, or these lines are full. */
  short = new Map<string, 'none' | 'heart' | string[]>();
  jams = new Set<string>();
  linked = new Set<string>();
  pumped = 0;

  data(): NetData {
    return structuredClone({ joins: this.joins, lines: this.lines, next: this.next });
  }
  load(d: NetData): void {
    const c = structuredClone(d);
    this.joins = c.joins;
    this.lines = c.lines;
    this.next = c.next;
    this.solve();
  }

  // ---------------------------------------------------------------- places and needs

  /** Every zone that is in play, the outer ones first. */
  zones(): string[] {
    return [...this.parts, ...[...this.opened].filter((id) => this.parts.includes(partOf(id))).sort((a, b) => depthOf(a) - depthOf(b))];
  }
  /** Places that use blood themselves: not the opened ones, their insides do. */
  leaves(id = 'body'): Place[] {
    if (id === 'body') return this.parts.flatMap((p) => this.leaves(p));
    return zone(id).places.flatMap((p) => (this.opened.has(p.id) ? this.leaves(p.id) : [p]));
  }
  need(p: Place, work = this.work): number {
    return Math.ceil(p.need * (work[partOf(p.id)] ?? 1) - 1e-9);
  }
  /** What a place or zone gets and needs, all of its insides included. */
  sum(id: string, work = this.work): { got: number; need: number } {
    const ps = depthOf(id) > 1 && !this.opened.has(id) ? [place(id)] : this.leaves(id);
    let got = 0;
    let need = 0;
    for (const p of ps) {
      got += this.got.get(p.id) ?? 0;
      need += this.need(p, work);
    }
    return { got, need };
  }
  ok(id: string): boolean {
    const s = this.sum(id);
    return s.got >= s.need - 1e-6;
  }

  // ---------------------------------------------------------------- drawing

  at(node: string): Pt {
    if (node === 'heart') return HEART;
    const j = this.joins[node];
    if (j) return j.p;
    if (node.endsWith('^')) return zone(node.slice(0, -1)).gate;
    return depthOf(node) === 1 ? zone(node).gate : place(node).p;
  }
  /** Vessel used by one step of thickness. Deeper lines are finer, so they cost by their zone and not by the ruler. */
  static length(l: Pick<Line, 'pts' | 'zone'>): number {
    const cm = pathLength(l.pts);
    return depthOf(l.zone) < 2 ? cm : (cm / zone(l.zone).r) * 1.9;
  }
  static cost(l: Line): number {
    return Network.length(l) * l.size;
  }
  get used(): number {
    return Math.round(this.lines.reduce((s, l) => s + Network.cost(l), 0));
  }
  add(a: string, b: string, pts: Pt[], z: string, size = 1): Line {
    const l: Line = { id: 'l' + this.next++, a, b, pts, zone: z, size };
    this.lines.push(l);
    return l;
  }
  join(p: Pt, z: string): string {
    const id = 'j' + this.next++;
    this.joins[id] = { p, zone: z };
    return id;
  }
  /** Put a junction in a line, at the point nearest to `at`. */
  split(line: Line, at: Pt): string {
    const { pts } = line;
    let best = { d: Infinity, i: 1, q: pts[0]! };
    for (let i = 1; i < pts.length; i++) {
      const s = segDist(at, pts[i - 1]!, pts[i]!);
      const q: Pt = [pts[i - 1]![0] + (pts[i]![0] - pts[i - 1]![0]) * s.t, pts[i - 1]![1] + (pts[i]![1] - pts[i - 1]![1]) * s.t];
      if (s.d < best.d) best = { d: s.d, i, q };
    }
    const id = this.join(best.q, line.zone);
    this.lines = this.lines.filter((l) => l !== line);
    this.add(line.a, id, [...pts.slice(0, best.i), best.q], line.zone, line.size);
    this.add(id, line.b, [best.q, ...pts.slice(best.i)], line.zone, line.size);
    return id;
  }
  remove(line: Line): void {
    this.lines = this.lines.filter((l) => l !== line);
    this.tidy(line.a);
    this.tidy(line.b);
  }
  removeJoin(id: string): void {
    for (const l of this.lines.filter((q) => q.a === id || q.b === id)) if (this.lines.includes(l)) this.remove(l);
  }
  /** A junction that no longer joins anything disappears. */
  private tidy(id: string): void {
    if (!this.joins[id]) return;
    const t = this.lines.filter((l) => l.a === id || l.b === id);
    if (!t.length) delete this.joins[id];
    else if (t.length === 2 && t[0]!.size === t[1]!.size) {
      const [x, y] = t as [Line, Line];
      const a = x.b === id ? x.a : x.b;
      const b = y.a === id ? y.b : y.a;
      if (a === b) return;
      const px = x.b === id ? x.pts : [...x.pts].reverse();
      const py = y.a === id ? y.pts : [...y.pts].reverse();
      this.lines = this.lines.filter((l) => l !== x && l !== y);
      delete this.joins[id];
      this.add(a, b, [...px, ...py.slice(1)], x.zone, x.size);
    }
  }
  move(id: string, to: Pt): void {
    const j = this.joins[id]!;
    const d: Pt = [to[0] - j.p[0], to[1] - j.p[1]];
    j.p = to;
    for (const l of this.lines) {
      if (l.a !== id && l.b !== id) continue;
      const k = l.pts.length - 1;
      l.pts = l.pts.map((p, i): Pt => {
        const f = l.b === id ? i / k : 1 - i / k;
        return [p[0] + d[0] * f, p[1] + d[1] * f];
      });
    }
  }
  /** Lead a line around the places it does not belong to, so nothing hides underneath them. */
  around(pts: Pt[], z: string, ends: string[]): Pt[] {
    const Z = zone(z);
    const R = z === 'body' ? 12.6 : Z.r * 1.62;
    const own = new Set(ends);
    const os = z === 'body' ? ['head', 'belly', 'legR', 'legL', 'armL', 'armR'].filter((p) => !own.has(p)).map((p) => zone(p).c) : Z.places.filter((p) => !own.has(p.id)).map((p) => p.p);
    if (!os.some((o) => pts.some((p, i) => i > 0 && segDist(o, pts[i - 1]!, p).d < R))) return pts;
    let out: Pt[] = [pts[0]!];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1]!, pts[i]!];
      const n = Math.ceil(dist(a, b) / (R * 0.2));
      for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    const [a, b] = [pts[0]!, pts[pts.length - 1]!];
    const l = Math.max(1e-6, dist(a, b));
    for (const o of os) {
      const near = out.reduce((m, p) => (dist(p, o) < dist(m, o) ? p : m));
      let ux = -(b[1] - a[1]) / l;
      let uy = (b[0] - a[0]) / l;
      if ((near[0] - o[0]) * ux + (near[1] - o[1]) * uy < 0) {
        ux = -ux;
        uy = -uy;
      }
      out = out.map((p, i) => {
        if (!i || i === out.length - 1) return p;
        const dx = p[0] - o[0];
        const dy = p[1] - o[1];
        const side = dx * ux + dy * uy;
        const along = dy * ux - dx * uy;
        if (Math.abs(along) >= R) return p;
        const want = Math.sqrt(R * R - along * along);
        return side >= want ? p : [p[0] + ux * (want - side), p[1] + uy * (want - side)];
      });
    }
    return smooth(out, 5);
  }

  // ---------------------------------------------------------------- blood

  solve(): void {
    this.dream = null;
    const index = new Map<string, number>();
    const adj: number[][] = [];
    const node = (id: string): number => {
      let i = index.get(id);
      if (i === undefined) {
        i = adj.length;
        index.set(id, i);
        adj.push([]);
      }
      return i;
    };
    // edge e runs from ea[e] to eb[e]; adj holds e * 2 when leaving from a and e * 2 + 1 when leaving from b
    const ea: number[] = [];
    const eb: number[] = [];
    const cap: number[] = [];
    const f: number[] = [];
    const edge = (a: string, b: string, c: number): void => {
      const e = ea.length;
      const [i, j] = [node(a), node(b)];
      ea.push(i);
      eb.push(j);
      cap.push(c === Infinity ? 1e9 : Math.floor(c * Q));
      f.push(0);
      adj[i]!.push(e * 2);
      adj[j]!.push(e * 2 + 1);
    };
    const S = node('source');
    for (const l of this.lines) edge(l.a, l.b, CAP[l.size]!);
    const heartEdge = ea.length;
    edge('source', 'heart', this.heart);
    if (this.free) edge('source', this.free, Infinity);
    for (const id of this.opened) edge(id, id + '^', Infinity);

    const leaves = this.leaves();
    const left = leaves.map((p) => this.need(p) * Q);
    const got = leaves.map(() => 0);
    const from = new Int32Array(adj.length + leaves.length).fill(-1);
    const seen = new Int32Array(adj.length + leaves.length);
    const queue = new Int32Array(adj.length + leaves.length);
    let round = 0;
    let n = 0;
    /** Walk back from a place to the source, through edges with room left. */
    const seek = (start: number): boolean => {
      round++;
      n = 0;
      queue[n++] = start;
      seen[start] = round;
      for (let h = 0; h < n; h++) {
        const v = queue[h]!;
        if (v === S) return true;
        for (const x of adj[v]!) {
          const e = x >> 1;
          const u = x & 1 ? ea[e]! : eb[e]!;
          // blood would run from u to v: along the edge when v is its end
          if (seen[u] !== round && cap[e]! - (x & 1 ? f[e]! : -f[e]!) >= 1) {
            seen[u] = round;
            from[u] = x;
            queue[n++] = u;
          }
        }
      }
      return false;
    };
    const at = leaves.map((p) => node(p.id));
    const step = leaves.length > 90 ? Q : 1;
    let live = leaves.map((_, i) => i).filter((i) => left[i]! > 0);
    while (live.length)
      live = live.filter((i) => {
        for (let k = 0; k < step; k++) {
          if (!seek(at[i]!)) return false;
          for (let v = S; v !== at[i]; ) {
            const x = from[v]!;
            const e = x >> 1;
            f[e]! += x & 1 ? 1 : -1;
            v = x & 1 ? eb[e]! : ea[e]!;
          }
          got[i]!++;
          if (--left[i]! <= 0) return false;
        }
        return true;
      });

    // who hangs on the source at all
    const reach = (room: boolean): Uint8Array => {
      const on = new Uint8Array(adj.length);
      const go = [S];
      on[S] = 1;
      while (go.length)
        for (const x of adj[go.pop()!]!) {
          const e = x >> 1;
          const u = x & 1 ? ea[e]! : eb[e]!;
          if (on[u] || (room && cap[e]! - (x & 1 ? -f[e]! : f[e]!) < 1)) continue;
          on[u] = 1;
          go.push(u);
        }
      return on;
    };
    const on = reach(false);
    const fresh = reach(true);
    this.linked = new Set([...index].filter(([, i]) => on[i]).map(([id]) => id));
    this.flow = new Map(this.lines.map((l, e) => [l.id, f[e]! / Q]));
    this.pumped = f[heartEdge]! / Q;
    this.got = new Map(leaves.map((p, i) => [p.id, got[i]! / Q]));
    this.short = new Map();
    this.jams = new Set();
    // with the heart at its limit a thicker line only moves blood from one place to another
    const spent = cap[heartEdge]! - f[heartEdge]! < 1;
    leaves.forEach((p, i) => {
      if (left[i]! <= 0) return;
      if (!on[at[i]!]) {
        this.short.set(p.id, 'none');
        return;
      }
      if (spent) {
        this.short.set(p.id, 'heart');
        return;
      }
      // the full lines around everything that could still reach this place; of those, the ones with blood waiting
      seek(at[i]!);
      const full: number[] = [];
      for (let h = 0; h < n; h++)
        for (const x of adj[queue[h]!]!) {
          const e = x >> 1;
          if (seen[x & 1 ? ea[e]! : eb[e]!] !== round) full.push(e);
        }
      const near = full.filter((e) => fresh[ea[e]!] || fresh[eb[e]!]);
      const ids = (near.length ? near : full).filter((e) => e < this.lines.length).map((e) => this.lines[e]!.id);
      this.short.set(p.id, ids);
      ids.forEach((id) => this.jams.add(id));
    });
  }

  /** What every line would carry if nothing held the blood back. A line that waits for another one is not too thick. */
  private wanted(): Map<string, number> {
    if (this.dream) return this.dream;
    const sizes = this.lines.map((l) => l.size);
    const heart = this.heart;
    this.heart = Infinity;
    for (const l of this.lines) l.size = CAP.length - 1;
    this.solve();
    const out = this.flow;
    this.lines.forEach((l, i) => (l.size = sizes[i]!));
    this.heart = heart;
    this.solve();
    return (this.dream = out);
  }
  private dream: Map<string, number> | null = null;
  /** This line can be thinner without anyone getting less, now or later. */
  loose(l: Line): boolean {
    return l.size > 1 && CAP[l.size - 1]! >= Math.max(Math.abs(this.flow.get(l.id) ?? 0), Math.abs(this.wanted().get(l.id) ?? 0));
  }
  /** The line that gives most vessel back without anyone getting less. */
  spare(): Line | undefined {
    return this.lines.filter((l) => this.loose(l)).sort((a, b) => Network.length(b) - Network.length(a))[0];
  }
  lineOf(id: string | null): Line | undefined {
    return id ? this.lines.find((l) => l.id === id) : undefined;
  }

  // ---------------------------------------------------------------- ready-made networks

  /** Which finished zone looks like this empty one, so its lines can be copied. */
  twin(z: string): string | null {
    if (this.lines.some((l) => l.zone === z)) return null;
    const mirror: Record<string, string> = { legL: 'legR', legR: 'legL', armL: 'armR', armR: 'armL' };
    const has = (o: string): boolean => {
      const ls = this.lines.filter((l) => l.zone === o);
      return zone(o).places.every((p) => ls.some((l) => l.a === p.id || l.b === p.id));
    };
    if (depthOf(z) === 1) return mirror[z] && has(mirror[z]!) ? mirror[z]! : null;
    const n = zone(z).places.length;
    return [...this.opened].reverse().find((o) => o !== z && zone(o).places.length === n && has(o)) ?? null;
  }
  copy(from: string, to: string): void {
    const [F, T] = [zone(from), zone(to)];
    const flip = F.depth === 1 ? -1 : 1;
    const k = F.depth === 1 ? 1 : T.r / F.r;
    const put = (p: Pt): Pt => (F.depth === 1 ? [p[0] * flip, p[1]] : [T.c[0] + (p[0] - F.c[0]) * k, T.c[1] + (p[1] - F.c[1]) * k]);
    const name = new Map<string, string>([[gateOf(from), gateOf(to)]]);
    F.places.forEach((p, i) => name.set(p.id, T.places[i]!.id));
    for (const [id, j] of Object.entries(this.joins)) if (j.zone === from) name.set(id, this.join(put(j.p), to));
    for (const l of this.lines.filter((q) => q.zone === from)) this.add(name.get(l.a)!, name.get(l.b)!, l.pts.map(put), to, l.size);
  }
  /** A sensible network for a zone. Later chapters start with it, and the tests build with it. */
  example(z: string): void {
    if (z === 'body') {
      for (const p of this.parts) if (!this.lines.some((l) => l.zone === z && (l.a === p || l.b === p))) this.link(z, 'heart', p);
      return;
    }
    const { joins, links } = plan(z);
    const ids = joins.map((p) => this.join(p, z));
    const name = (t: string): string => (t === 'g' ? gateOf(z) : t[0] === 'j' ? ids[Number(t[1])]! : zone(z).places[Number(t[1])]!.id);
    for (const l of links) this.link(z, name(l.slice(0, -2)), name(l.slice(-2)));
  }
  private link(z: string, a: string, b: string): void {
    this.add(a, b, this.around([this.at(a), this.at(b)], z, [a, b]), z);
  }
  /** Give every line the size it needs and no more. */
  fit(max = 5): void {
    this.solve();
    for (let i = 0; i < 200; i++) {
      const thin = this.lines.filter((q) => this.jams.has(q.id) && q.size < max);
      if (!thin.length) break;
      for (const l of thin) l.size++;
      this.solve();
    }
    for (const l of this.lines) while (l.size > 1 && CAP[l.size - 1]! >= Math.abs(this.flow.get(l.id) ?? 0)) l.size--;
    this.solve();
  }
  nodeZone(id: string): string {
    return this.joins[id]?.zone ?? (id === 'heart' ? 'body' : id.endsWith('^') ? id.slice(0, -1) : parentOf(id));
  }
}

/** One branch after another: g is the gate, j a junction and p a place. */
function plan(z: string): { joins: Pt[]; links: string[] } {
  const { places, gate, c, r } = zone(z);
  const [a, b] = places.map((p) => p.p) as [Pt, Pt];
  if (z === 'head') return { joins: [[0, 21], [0, 9.4]], links: ['gj0', 'j0p2', 'j0j1', 'j1p0', 'j1p1'] };
  if (z === 'belly') return { joins: [[0, 70]], links: ['gj0', 'j0p0', 'j0p1', 'j0p2'] };
  if (depthOf(z) === 1) return { joins: [[gate[0], a[1] - r], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]], links: ['gj0', 'j0p0', 'j0j1', 'j1p1', 'j1p2'] };
  const R = r / 0.23;
  const at = (y: number): Pt => [c[0], c[1] + y * R];
  if (places.length === 3) return { joins: [at(-0.62)], links: ['gj0', 'j0p0', 'j0p1', 'j0p2'] };
  if (places.length === 4) return { joins: [at(-0.68), at(0.24)], links: ['gj0', 'j0p0', 'j0p1', 'j0j1', 'j1p2', 'j1p3'] };
  return { joins: [at(-0.75)], links: ['gj0', 'j0p0', 'j0p1', 'j0p2', 'p2p3', 'p2p4'] };
}

export function smooth(pts: Pt[], times: number): Pt[] {
  for (let k = 0; k < times; k++)
    pts = pts.map((p, i): Pt => {
      const a = pts[i - 1];
      const b = pts[i + 1];
      return a && b ? [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] : p;
    });
  return pts;
}
