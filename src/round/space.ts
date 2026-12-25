import { anatomy } from '../content/anatomy';
import { dist, type Pt } from '../sim/geom';

/** The room in which vessels can lie. They never leave it. */
export class Space {
  private readonly open: Float32Array;
  private readonly cols: number;
  private readonly rows: number;
  private readonly step = 1.6;

  /** `depth` says how far a point is from the skin, in cm; negative is outside. */
  constructor(readonly box: [number, number, number, number], readonly depth: (p: Pt) => number) {
    this.cols = Math.ceil(box[2] / this.step) + 1;
    this.rows = Math.ceil(box[3] / this.step) + 1;
    this.open = new Float32Array(this.cols * this.rows);
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) this.open[r * this.cols + c] = depth(this.at(c, r));
  }
  private at(c: number, r: number): Pt {
    return [this.box[0] + c * this.step, this.box[1] + r * this.step];
  }
  inside(p: Pt): boolean {
    return this.depth(p) > 0.4;
  }
  /** Does a whole path lie inside? */
  holds(path: Pt[]): boolean {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const n = Math.max(1, Math.ceil(dist(a, b)));
      for (let k = 0; k <= n; k++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        if (!this.inside(p)) return false;
      }
    }
    return true;
  }
  /** The shortest way that stays inside, a little away from the skin where there is room. */
  way(a: Pt, b: Pt): Pt[] {
    if (this.holds([a, b])) return [a, b];
    const N = this.cols * this.rows;
    const cell = (p: Pt): number => {
      const c0 = Math.round((p[0] - this.box[0]) / this.step);
      const r0 = Math.round((p[1] - this.box[1]) / this.step);
      let best = -1;
      let d = 1e9;
      for (let r = Math.max(0, r0 - 4); r <= Math.min(this.rows - 1, r0 + 4); r++) for (let c = Math.max(0, c0 - 4); c <= Math.min(this.cols - 1, c0 + 4); c++) {
        const i = r * this.cols + c;
        const e = dist(this.at(c, r), p);
        if (this.open[i]! > 0.9 && e < d) [d, best] = [e, i];
      }
      return best;
    };
    const s = cell(a);
    const t = cell(b);
    if (s < 0 || t < 0) return [a, b];
    const cost = new Float32Array(N).fill(1e9);
    const from = new Int32Array(N).fill(-1);
    cost[s] = 0;
    // buckets by rounded cost: the grid is small, so this is quick enough to run while you draw
    const heap: number[][] = [[s]];
    for (let q = 0; q < heap.length; q++) {
      const list = heap[q];
      if (!list) continue;
      for (const i of list) {
        if (Math.floor(cost[i]! * 2) < q) continue;
        if (i === t) q = 1e9;
        const c = i % this.cols;
        const r = (i - c) / this.cols;
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
          if ((!x && !y) || c + x < 0 || c + x >= this.cols || r + y < 0 || r + y >= this.rows) continue;
          const j = i + y * this.cols + x;
          const o = this.open[j]!;
          if (o <= 0.9) continue;
          const e = cost[i]! + (x && y ? 1.41 : 1) * (o < 2.4 ? 1.35 : 1);
          if (e >= cost[j]! - 1e-6) continue;
          cost[j] = e;
          from[j] = i;
          (heap[Math.floor(e * 2)] ??= []).push(j);
        }
      }
    }
    if (from[t]! < 0) return [a, b];
    const pts: Pt[] = [b];
    for (let i = t; i >= 0; i = from[i]!) pts.push(this.at(i % this.cols, Math.floor(i / this.cols)));
    pts.push(a);
    pts.reverse();
    // pull the string tight, then round the corners
    const tight: Pt[] = [pts[0]!];
    for (let i = 0; i < pts.length - 1;) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.holds([pts[i]!, pts[j]!])) j--;
      tight.push(pts[j]!);
      i = j;
    }
    // a corner in a narrow place is rounded less
    for (const k of [0.25, 0.12, 0.05]) {
      const soft = round(tight, k);
      if (this.holds(soft)) return soft;
    }
    return tight;
  }
}
const round = (q: Pt[], f: number): Pt[] => {
  for (let k = 0; k < 2; k++) q = q.flatMap((p, i): Pt[] => {
    const n = q[i + 1];
    if (!n) return [p];
    const x: Pt = [p[0] + (n[0] - p[0]) * f, p[1] + (n[1] - p[1]) * f];
    const y: Pt = [n[0] - (n[0] - p[0]) * f, n[1] - (n[1] - p[1]) * f];
    return i === 0 ? [p, y] : i === q.length - 2 ? [x, n] : [x, y];
  });
  return q;
};

let body: Space | null = null;
/** The body: everything within its skin. */
export const bodySpace = (): Space => (body ??= new Space([-42, 0, 84, 182], (p) => {
  let best = -99;
  for (const [ax, ay, ar, bx, by, br] of anatomy('walk').bones) {
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / Math.max(0.001, dx * dx + dy * dy)));
    best = Math.max(best, ar + (br - ar) * t - Math.hypot(p[0] - ax - dx * t, p[1] - ay - dy * t));
  }
  return best;
}));
/** The inside of an organ, in units of its own. */
export const RX = 30;
export const RY = 40;
export const organSpace = new Space([-RX, -RY, RX * 2, RY * 2], (p) => (1 - Math.hypot(p[0] / RX, p[1] / RY)) * RX);
