import { GROUP_OF, muscleOf } from './body';
import type { Net } from './net';
import { emptySnap } from './net';
import { tempFactor } from './physio';
import { steady, type Cond } from './steady';
import type { Group, Snap } from './types';

/** One small change to the design and what it would really do, found by solving the network again. */
export interface Candidate {
  kind: 'vessel' | 'valve';
  /** Vessel index, or index of the first organ in the valve group. */
  index: number;
  group?: Group;
  step: 1 | -1;
  gain: number;
}

export type Cause = 'fine' | 'no-supply' | 'no-return' | 'narrow' | 'too-open' | 'spent' | 'limit' | 'hot' | 'cold' | 'heart-max' | 'lactate' | 'fuel';
export interface Diagnosis {
  cause: Cause;
  /** Organ index that suffers most, −1 when the whole body does. */
  organ: number;
  /** Vessel index to point at, −1 for none. */
  vessel: number;
  /** 0 (fine) to 1 (failing). */
  severity: number;
  best: Candidate | null;
}

/** Same conditions, as read from a snapshot of a run. */
export function condOf(s: Snap, base: Cond): Cond {
  return { ...base, hr: s.hr, act: s.organs.map((o) => o.act), valve: s.organs.map((o) => o.valve), core: s.core, lac: s.lac, fuel: s.fuel };
}

/** How good a state is: power, with heavy penalties for what ends a run. */
export function merit(net: Net, s: Snap, long: boolean): number {
  let m = s.perf;
  net.organs.forEach((o, i) => {
    const x = s.organs[i]!;
    if (o.kind === 'brain') m -= 3 * Math.max(0, 0.85 - x.sat);
    else if (o.kind === 'cor') m -= 2 * Math.max(0, 0.8 - x.sat);
    else if (o.kind === 'gut' || o.kind === 'liver') m += 0.08 * Math.min(1, x.sat);
  });
  m -= Math.max(0, 70 - s.pa) * 0.02;
  // heat: judge the balance only where the event is long enough to feel it
  if (long && s.heatIn > 1) m -= 0.45 * Math.max(0, 1 - s.heatOut / s.heatIn) * (net.organs.some((o) => o.kind === 'skin') ? 1 : 0);
  return m;
}

/**
 * Try one size up and down on every vessel and a small change on every valve, solve each network
 * again and rank by effect. A true answer rather than a guess.
 */
export function bottlenecks(net: Net, c: Cond, valves: Group[], long: boolean): Candidate[] {
  const out: Candidate[] = [];
  const s = emptySnap(net);
  const now = merit(net, steady(net, c, s), long);
  for (let i = 0; i < net.nV; i++) {
    const v = net.vessels[i]!;
    for (const step of [1, -1] as const) {
      if (v.size + step < 1 || v.size + step > 9) continue;
      v.size += step;
      net.resize();
      out.push({ kind: 'vessel', index: i, step, gain: merit(net, steady(net, c, s), long) - now });
      v.size -= step;
    }
  }
  net.resize();
  for (const g of valves) {
    const members = net.organs.map((o, i) => (GROUP_OF[o.kind] === g ? i : -1)).filter((i) => i >= 0);
    if (!members.length) continue;
    for (const step of [1, -1] as const) {
      const valve = Array.from(c.valve);
      const v = Math.min(1, Math.max(0, valve[members[0]!]! + step * 0.2));
      if (Math.abs(v - valve[members[0]!]!) < 0.01) continue;
      for (const m of members) valve[m] = v;
      out.push({ kind: 'valve', index: members[0]!, group: g, step, gain: merit(net, steady(net, { ...c, valve }, s), long) - now });
    }
  }
  steady(net, c, s);
  return out.sort((a, b) => b.gain - a.gain);
}

/** Vessels between the aorta and an organ's inlet, following the strongest flow upstream. */
function supplyPath(net: Net, organ: number, s: Snap): number[] {
  const path: number[] = [];
  const seen = new Set<number>();
  let at = net.oIn[organ]!;
  while (at !== 0 && !seen.has(at)) {
    seen.add(at);
    let best = -1;
    let flow = 1e-6;
    let next = -1;
    for (let e = 0; e < net.nV + net.nO; e++) {
      const f = net.f[e]!;
      const to = f > 0 ? net.eTo[e]! : net.eFrom[e]!;
      if (to === at && Math.abs(f) > flow) {
        flow = Math.abs(f);
        best = e;
        next = f > 0 ? net.eFrom[e]! : net.eTo[e]!;
      }
    }
    if (best < 0) break;
    if (best < net.nV) path.push(best);
    at = next;
  }
  void s;
  return path;
}
function returnPath(net: Net, organ: number): number[] {
  const path: number[] = [];
  const seen = new Set<number>();
  let at = net.oOut[organ]!;
  while (at !== 1 && !seen.has(at)) {
    seen.add(at);
    let best = -1;
    let flow = 1e-6;
    let next = -1;
    for (let e = 0; e < net.nV + net.nO; e++) {
      const f = net.f[e]!;
      const from = f > 0 ? net.eFrom[e]! : net.eTo[e]!;
      if (from === at && Math.abs(f) > flow) {
        flow = Math.abs(f);
        best = e;
        next = f > 0 ? net.eTo[e]! : net.eFrom[e]!;
      }
    }
    if (best < 0) break;
    if (best < net.nV) path.push(best);
    at = next;
  }
  return path;
}

/**
 * Find the organ in most trouble and the reason. Each possible cause is tested with an
 * experiment on the solved network; the cause whose cure helps this organ most is named.
 */
export function diagnose(net: Net, c: Cond, valves: Group[], long: boolean, ranked = bottlenecks(net, c, valves, long)): Diagnosis {
  const s = emptySnap(net);
  steady(net, c, s);
  const best = ranked[0] && ranked[0].gain > 0.004 ? ranked[0] : null;
  const none: Diagnosis = { cause: 'fine', organ: -1, vessel: -1, severity: 0, best };

  const reach = connected(net);
  for (let i = 0; i < net.nO; i++) {
    const k = net.organs[i]!.kind;
    const optional = k === 'skin' || k === 'gut' || k === 'liver' || (muscleOf(k) !== null && c.act[i]! < 0.1);
    if (reach.in[i] && !reach.out[i]) return { cause: 'no-return', organ: i, vessel: -1, severity: 1, best };
    if (!reach.in[i] && !optional) return { cause: 'no-supply', organ: i, vessel: -1, severity: 1, best };
  }

  // the organ that suffers most, vital ones first
  let organ = -1;
  let bad = 0;
  net.organs.forEach((o, i) => {
    if (o.kind === 'skin') return;
    const m = muscleOf(o.kind);
    if (m && c.act[i]! < 0.1) return;
    const weight = o.kind === 'brain' ? 2.4 : o.kind === 'cor' ? 2 : m ? 1 : 0.35;
    const lack = (1 - s.organs[i]!.sat) * weight * (reach.in[i] ? 1 : 0);
    if (lack > bad) {
      bad = lack;
      organ = i;
    }
  });
  const balance = s.heatIn > 1 ? s.heatOut / s.heatIn : 1;
  const heatLoss = 1 - tempFactor(s.core);
  const skin = net.organs.findIndex((o) => o.kind === 'skin');
  if (s.core > 39 && balance < 0.95 && heatLoss > 0.04) return { cause: 'hot', organ: skin, vessel: -1, severity: Math.min(1, (s.core - 38.6) / 1.4), best };
  if (s.core < 36.3 && balance > 1.05) return { cause: 'cold', organ: skin, vessel: -1, severity: Math.min(1, (36.6 - s.core) / 1.6), best };
  if (organ < 0 || bad < 0.08) {
    if (long && skin >= 0 && balance < 0.75) return { cause: 'hot', organ: skin, vessel: -1, severity: 0.5 * (1 - balance), best };
    if (s.pa < 65) return { cause: 'too-open', organ: -1, vessel: widest(net), severity: 0.8, best };
    if (s.fuel < 0.85) return { cause: 'fuel', organ: net.organs.findIndex((o) => o.kind === 'liver' || o.kind === 'gut'), vessel: -1, severity: 0.6, best };
    return none;
  }
  const o = s.organs[organ]!;
  const sat = o.sat;
  const severity = Math.min(1, bad);

  // Experiment 1: replace what arrives by fresh blood.
  const fresh = o.o2in > 0 ? Math.min(1, (sat * c.o2) / o.o2in) - sat : 0;
  // Experiment 2: widen the worst vessel on this organ's own route by two sizes.
  const t = emptySnap(net);
  let wide = 0;
  let vessel = -1;
  let worst = -1;
  let drop = 0;
  for (const v of [...supplyPath(net, organ, s), ...returnPath(net, organ)]) {
    const d = Math.abs(s.np[net.vFrom[v]!]! - s.np[net.vTo[v]!]!);
    if (d > drop) {
      drop = d;
      worst = v;
    }
    const x = net.vessels[v]!;
    const keep = x.size;
    x.size = Math.min(9, keep + 2);
    net.resize();
    const g = steady(net, c, t).organs[organ]!.sat - sat;
    x.size = keep;
    if (g > wide) {
      wide = g;
      vessel = v;
    }
  }
  // Experiment 3: free blood by making everything one size smaller.
  const sizes = net.vessels.map((v) => v.size);
  net.vessels.forEach((v) => (v.size = Math.max(1, v.size - 1)));
  net.resize();
  const small = steady(net, c, t).organs[organ]!.sat - sat;
  net.vessels.forEach((v, i) => (v.size = sizes[i]!));
  net.resize();
  steady(net, c, s);

  const heartMax = s.q > 0.93 * ((c.hr * net.body.stroke * s.pv) / (s.pv + net.body.pvHalf)) || s.pa < 85;
  if (s.pa < 60 || (small > 0.015 && small > wide)) return { cause: 'too-open', organ: s.pa < 60 ? -1 : organ, vessel: widest(net), severity: Math.max(severity, s.pa < 60 ? 0.9 : 0), best };
  if (fresh > 0.1 && fresh > wide) return { cause: 'spent', organ, vessel: supplyPath(net, organ, s)[0] ?? -1, severity, best };
  if (wide > 0.012) return { cause: 'narrow', organ, vessel: vessel < 0 ? worst : vessel, severity, best };
  if (fresh > 0.03) return { cause: 'spent', organ, vessel: supplyPath(net, organ, s)[0] ?? -1, severity, best };
  if (muscleOf(net.organs[organ]!.kind) && c.lac > 9 && s.organs[organ]!.lac > 13) return { cause: 'lactate', organ, vessel: -1, severity, best };
  return { cause: heartMax ? 'heart-max' : 'limit', organ, vessel: -1, severity, best };
}

function widest(net: Net): number {
  let k = -1;
  let v = 0;
  for (let i = 0; i < net.nV; i++)
    if (net.vVol[i]! > v) {
      v = net.vVol[i]!;
      k = i;
    }
  return k;
}

/** Which organs hang on a route from A, and which have a route on to V? */
export function connected(net: Net): { in: boolean[]; out: boolean[] } {
  const spread = (start: number, blockV: boolean): Uint8Array => {
    const seen = new Uint8Array(net.names.length);
    seen[start] = 1;
    for (let ch = true; ch; ) {
      ch = false;
      for (let e = 0; e < net.nV; e++) {
        const a = net.vFrom[e]!;
        const b = net.vTo[e]!;
        if (seen[a] !== seen[b]) {
          seen[a] = seen[b] = 1;
          ch = true;
        }
      }
      // cross beds forwards from the aorta, backwards from the vena cava
      for (let i = 0; i < net.nO; i++) {
        const from = blockV ? net.oIn[i]! : net.oOut[i]!;
        const to = blockV ? net.oOut[i]! : net.oIn[i]!;
        if (seen[from] && !seen[to]) {
          seen[to] = 1;
          ch = true;
        }
      }
    }
    return seen;
  };
  const a = spread(0, true);
  const v = spread(1, false);
  return { in: Array.from(net.oIn, (n) => a[n] === 1), out: Array.from(net.oOut, (n) => v[n] === 1) };
}
