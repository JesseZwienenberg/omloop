import type { Design } from './design';
import { cloneDesign, compile } from './design';
import { evaluate, type Result, type Task } from './evaluate';
import type { Net } from './net';
import { Rng } from './rng';

export type Aim = 'time' | 'energy' | 'vol';

export interface ClimbOptions {
  aim: Aim;
  seeds?: number[];
  dt?: number;
  /** Vessel indices that change size together, e.g. left and right leg. */
  ties?: number[][];
  sizes?: boolean;
  valves?: boolean;
  rules?: boolean;
  maxEvals?: number;
  maxVol?: number;
  seed?: number;
}

const VALVES = [0, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1];

export function cost(rs: Result[], aim: Aim, limit: number, task: Task, maxVol = Infinity): number {
  let c = 0;
  for (const r of rs) {
    if (r.vol > maxVol) c += 3e6 + r.vol;
    else if (!r.finished) c += 1e6 * (2 - r.progress);
    else if (!r.completed) {
      let miss = Math.max(0, r.time / limit - 1);
      task.goals.forEach((g, i) => (miss += 2 * Math.max(0, g.min - r.goals[i]!)));
      c += 1e5 * (1 + miss);
    } else c += r[aim] + r.time * 1e-4;
  }
  return c / rs.length;
}

/** Steps for each rule value, so the search moves in useful amounts. */
const STEP = { pressure: 6, oxygen: 6, temp: 0.2, lactate: 1, heart: 8, phase: 1 } as const;

/**
 * Plain hill climbing over sizes, valves and rule values with full simulated runs.
 * It has no knowledge the player lacks: it only tries changes and keeps what helps.
 */
export function climb(task: Task, start: Design, o: ClimbOptions): { design: Design; cost: number; evals: number } {
  const seeds = o.seeds ?? [1];
  const dt = o.dt ?? 0.1;
  const rng = new Rng(o.seed ?? 1);
  let d = cloneDesign(start);
  const net: Net = compile(d, task.ports, task.organs, task.body);
  let evals = 0;
  const score = (x: Design): number => {
    x.vessels.forEach((v, i) => (net.vessels[i]!.size = v.size));
    net.resize();
    evals++;
    return cost(seeds.map((s) => evaluate(task, x, s, dt, net)), o.aim, task.limit, task, o.maxVol);
  };
  let best = score(d);
  const ties = o.ties ?? d.vessels.map((_, i) => [i]);
  const phases = [...new Set(task.ev.phases.map((p) => p.id))];

  type Move = (x: Design) => boolean;
  const moves: Move[] = [];
  const bump = (idx: number[], by: number): Move => (x) => {
    let ok = false;
    for (const i of idx) {
      const s = Math.min(9, Math.max(1, x.vessels[i]!.size + by));
      if (s !== x.vessels[i]!.size) ok = true;
      x.vessels[i]!.size = s;
    }
    return ok;
  };
  if (o.sizes !== false) {
    for (const t of ties) for (const by of [1, -1, 2, -2]) moves.push(bump(t, by));
    const all = d.vessels.map((_, i) => i);
    moves.push(bump(all, 1), bump(all, -1));
    // trade width between two vessels: escapes ridges that single steps cannot cross
    for (let k = 0; k < ties.length; k++) moves.push((x) => {
      const a = rng.pick(ties);
      const b = rng.pick(ties);
      return a !== b && bump(a, 1)(x) && bump(b, -1)(x);
    });
  }
  if (o.valves !== false)
    for (const p of phases) for (const g of task.valves) for (const by of [1, -1, 3, -3]) moves.push((x) => {
      const cur = x.plan[p]?.[g] ?? 1;
      let k = VALVES.reduce((a, v, i) => (Math.abs(v - cur) < Math.abs(VALVES[a]! - cur) ? i : a), 0);
      k = Math.min(VALVES.length - 1, Math.max(0, k + by));
      if (VALVES[k] === cur) return false;
      (x.plan[p] ??= {})[g] = VALVES[k]!;
      return true;
    });
  if (o.rules !== false)
    d.rules.forEach((_, i) => {
      for (const by of [1, -1, 2, -2]) {
        moves.push((x) => {
          const r = x.rules[i]!;
          r.value += by * STEP[r.sensor];
          return r.until === null || (r.cmp === 'above' ? r.until < r.value : r.until > r.value);
        });
        moves.push((x) => {
          const r = x.rules[i]!;
          if (r.until === null) return false;
          r.until += by * STEP[r.sensor];
          return r.cmp === 'above' ? r.until < r.value : r.until > r.value;
        });
        moves.push((x) => {
          const a = x.rules[i]!.act;
          if (a.kind !== 'valve') return false;
          const to = Math.min(1, Math.max(0, Math.round((a.to + by * 0.1) * 100) / 100));
          if (to === a.to) return false;
          a.to = to;
          return true;
        });
      }
    });

  const max = o.maxEvals ?? 1500;
  for (let improved = true; improved && evals < max; ) {
    improved = false;
    for (const mv of rng.shuffle(moves)) {
      if (evals >= max) break;
      const x = cloneDesign(d);
      if (!mv(x)) continue;
      const c = score(x);
      if (c < best - 1e-6) {
        best = c;
        d = x;
        improved = true;
      }
    }
  }
  return { design: d, cost: best, evals };
}
