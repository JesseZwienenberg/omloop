export type Pt = [number, number];

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Centripetal-ish Catmull-Rom through all points, sampled roughly every `step` cm. */
export function curve(points: Pt[], step = 1.6): Pt[] {
  const n = points.length;
  if (n < 2) return points.slice();
  const out: Pt[] = [points[0]!];
  for (let i = 0; i < n - 1; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    const p3 = points[i + 2] ?? [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    const d = dist(p1, p2);
    const k = Math.max(1, Math.round(d / step));
    // tangents limited by the local segment, which prevents loops on uneven spacing
    const l0 = Math.max(0.01, dist(p0, p1));
    const l2 = Math.max(0.01, dist(p2, p3));
    const m1: Pt = [((p2[0] - p0[0]) / (l0 + d)) * d, ((p2[1] - p0[1]) / (l0 + d)) * d];
    const m2: Pt = [((p3[0] - p1[0]) / (l2 + d)) * d, ((p3[1] - p1[1]) / (l2 + d)) * d];
    for (let j = 1; j <= k; j++) {
      const t = j / k;
      const t2 = t * t;
      const t3 = t2 * t;
      const a = 2 * t3 - 3 * t2 + 1;
      const b = t3 - 2 * t2 + t;
      const c = -2 * t3 + 3 * t2;
      const e = t3 - t2;
      out.push([a * p1[0] + b * m1[0] + c * p2[0] + e * m2[0], a * p1[1] + b * m1[1] + c * p2[1] + e * m2[1]]);
    }
  }
  return out;
}

export function pathLength(p: Pt[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += dist(p[i - 1]!, p[i]!);
  return l;
}

/** Ramer–Douglas–Peucker. Keeps strokes small and smooth. */
export function simplify(p: Pt[], eps: number): Pt[] {
  if (p.length < 3) return p.slice();
  const a = p[0]!;
  const b = p[p.length - 1]!;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = segDist(p[i]!, a, b).d;
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst < eps) return [a, b];
  return simplify(p.slice(0, at + 1), eps).slice(0, -1).concat(simplify(p.slice(at), eps));
}

export function segDist(p: Pt, a: Pt, b: Pt): { d: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l));
  return { d: Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t };
}

/** Nearest place on a polyline. `s` is the distance along it in cm. */
export function nearest(p: Pt, line: Pt[]): { d: number; at: Pt; s: number; i: number } {
  let best = { d: Infinity, at: line[0]!, s: 0, i: 0 };
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const r = segDist(p, a, b);
    const l = dist(a, b);
    if (r.d < best.d)
      best = { d: r.d, at: [a[0] + (b[0] - a[0]) * r.t, a[1] + (b[1] - a[1]) * r.t], s: s + l * r.t, i: i - 1 };
    s += l;
  }
  return best;
}

/** Shift a polyline sideways; positive is to the right of the direction of travel. */
export function offset(line: Pt[], by: number): Pt[] {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const l = Math.max(0.01, dist(a, b));
    return [p[0] - ((b[1] - a[1]) / l) * by, p[1] + ((b[0] - a[0]) / l) * by];
  });
}

export function crossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const k = rx * sy - ry * sx;
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * rx, a[1] + t * ry] : null;
}
