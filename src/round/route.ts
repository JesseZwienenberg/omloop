import { dist, nearest, pathLength, type Pt } from '../sim/geom';
import type { Line } from './net';
import type { Space } from './space';

/** Half the drawn width of a vessel, in cm. */
const half = (wide: unknown): number => (wide ? 2.8 : 1.7);

/**
 * Two vessels side by side must look like two vessels. Where a new one would run along an old one it moves
 * over until there is dark space between them. Crossing at an angle stays as it is drawn.
 */
export function apart(path: Pt[], lines: Iterable<Line>, space: Space): Pt[] {
  const len = pathLength(path);
  const old = [...lines];
  if (len < 14 || !old.length) return path;
  let pts = resample(path, Math.max(6, Math.round(len / 2)));
  for (let round = 0; round < 3; round++) {
    const n = pts.length;
    const push = new Array<number>(n).fill(0);
    let side = 0;
    const near = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)]!;
      const b = pts[Math.min(n - 1, i + 1)]!;
      const l = dist(a, b) || 1;
      const u: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      let lack = 0;
      let off = 0;
      for (const o of old) {
        const h = nearest(p, o.pts);
        const room = half(0) + half(o.wide) + 1.5;
        if (h.d >= room || room - h.d <= lack) continue;
        const q = o.pts[h.i]!;
        const r = o.pts[h.i + 1] ?? q;
        const m = dist(q, r) || 1;
        if (Math.abs((u[0] * (r[0] - q[0]) + u[1] * (r[1] - q[1])) / m) < 0.85) continue;
        lack = room - h.d;
        off = (p[0] - h.at[0]) * -u[1] + (p[1] - h.at[1]) * u[0];
      }
      if (lack) side += off;
      return { u, lack, off };
    });
    // the whole vessel moves to one side, the one it is on already
    const way = side >= -1e-6 ? 1 : -1;
    let worst = 0;
    near.forEach(({ lack, off }, i) => {
      if (!lack) return;
      const ends = Math.min(1, (Math.min(i, n - 1 - i) * len) / (n - 1) / 9);
      push[i] = (off * way >= 0 ? lack : lack + 2 * Math.abs(off)) * ends;
      worst = Math.max(worst, push[i]!);
    });
    if (worst < 0.3) break;
    for (let k = 0; k < 3; k++) for (let i = 1; i < n - 1; i++) push[i] = Math.max(push[i]! * 0.9, (push[i - 1]! + push[i]! * 2 + push[i + 1]!) / 4);
    pts = pts.map((p, i): Pt => {
      if (i === 0 || i === n - 1) return p;
      // as far as there is room under the skin
      for (let k = push[i]!; k > 0.2; k *= 0.6) {
        const q: Pt = [p[0] - near[i]!.u[1] * way * k, p[1] + near[i]!.u[0] * way * k];
        if (space.inside(q)) return q;
      }
      return p;
    });
    for (let k = 0; k < 2; k++) pts = pts.map((p, i): Pt => (i === 0 || i === n - 1 ? p : [(pts[i - 1]![0] + 2 * p[0] + pts[i + 1]![0]) / 4, (pts[i - 1]![1] + 2 * p[1] + pts[i + 1]![1]) / 4]));
    if (round === 2 || worst < 0.3) return space.holds(pts) ? pts : path;
  }
  return pathLength(pts) - len > 0.2 && space.holds(pts) ? pts : path;
}
function resample(p: Pt[], n: number): Pt[] {
  const step = pathLength(p) / n;
  const out: Pt[] = [p[0]!];
  let left = step;
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1]!;
    const b = p[i]!;
    let d = dist(a, b);
    while (d >= left && out.length < n) {
      a = [a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d];
      out.push(a);
      d = dist(a, b);
      left = step;
    }
    left -= d;
  }
  out.push(p.at(-1)!);
  return out;
}
