import type { Intensity, OrganKind, Snap, Valves } from './types';
import { GROUP_OF, muscleOf } from './body';
import { emptySnap, Net, steadyPressure } from './net';
import {
  effortOf, lactateClearance, lactateMade, opening, organDemand, performance, PERMEABILITY, skinCooling, targetHr,
} from './physio';

/** Everything the circulation settles towards. */
export interface Cond {
  hr: number;
  /** Per organ: activity (intensity) and valve. */
  act: ArrayLike<number>;
  valve: ArrayLike<number>;
  core: number;
  lac: number;
  o2: number;
  fuel: number;
  skinTemp: number;
  need?: Partial<Record<OrganKind, number>>;
  weight?: Intensity;
}

const bedG = new Float64Array(64);
const cO = new Float64Array(256);
const cL = new Float64Array(256);
const cW = new Float64Array(256);
const cF = new Float64Array(256);

/**
 * Exact steady state: one linear solve, one bisection for the pressures and one sweep
 * from high to low pressure for everything the blood carries. Takes microseconds, so the
 * editor, the bottleneck finder and the bot can all use the same true answer.
 */
export function steady(net: Net, c: Cond, out: Snap = emptySnap(net)): Snap {
  const { organs, body } = net;
  let bedVol = 0;
  for (let i = 0; i < organs.length; i++) {
    const o = organs[i]!;
    const op = opening(o.kind, c.valve[i]!, c.act[i]!);
    bedG[i] = o.gmax * body.bedConductance * op;
    bedVol += o.bedVolume * body.bedVolume * op;
    out.organs[i]!.open = op;
    out.organs[i]!.valve = c.valve[i]!;
    out.organs[i]!.act = c.act[i]!;
  }
  net.solve(bedG);
  const free = Math.max(0, body.blood - body.fixed - net.vesselVolume - bedVol);
  const p = steadyPressure(body, net.geq, free, c.hr);
  out.hr = c.hr;
  out.pa = p.pa;
  out.pv = p.pv;
  out.q = p.q;
  out.core = c.core;
  out.lac = c.lac;
  out.fuel = c.fuel;
  out.vesselVolume = net.vesselVolume;
  out.bedVolume = bedVol;
  out.free = free;
  sweep(net, c, out);
  return out;
}

/** Oxygen, lactate and warmth carried through a solved network at pressures out.pa / out.pv. */
export function sweep(net: Net, c: Cond, out: Snap): void {
  const { order, outStart, outEdge, eTo, eFrom, f, u, organs, body, nV } = net;
  const n = u.length;
  const dp = Math.max(0, out.pa - out.pv);
  for (let i = 0; i < n; i++) {
    cO[i] = cL[i] = cW[i] = cF[i] = 0;
    out.np[i] = out.pv + u[i]! * dp;
  }
  for (let i = 0; i < nV; i++) {
    out.flow[i] = f[i]! * dp;
    out.o2a[i] = out.o2b[i] = 0;
    out.warm[i] = 0;
  }
  for (const s of out.organs) {
    s.flow = s.uptake = s.o2in = 0;
    s.lac = c.lac;
  }
  cF[0] = 1;
  cO[0] = c.o2;
  cL[0] = c.lac;
  let heatIn = 0;
  let heatOut = 0;
  for (let k = 0; k < n; k++) {
    const i = order[k]!;
    if (cF[i]! <= 0) continue;
    const o2 = i === 0 ? c.o2 : cO[i]! / cF[i]!;
    const la = i === 0 ? c.lac : cL[i]! / cF[i]!;
    const wa = i === 0 ? 0 : cW[i]! / cF[i]!;
    for (let q = outStart[i]!; q < outStart[i + 1]!; q++) {
      const e = outEdge[q]!;
      const fwd = f[e]! > 0;
      const to = fwd ? eTo[e]! : eFrom[e]!;
      const flow = Math.abs(f[e]!) * dp;
      let o = o2;
      let l = la;
      let w = wa;
      if (e < nV) {
        out.o2a[e] = out.o2b[e] = o2;
        out.warm[e] = wa;
      } else {
        const j = e - nV;
        const org = organs[j]!;
        const s = out.organs[j]!;
        const need = organDemand(org, body, c.act[j]!, c.hr, out.pa, c.need?.[org.kind] ?? 1);
        const up = Math.min(need, flow * o2 * Math.min(0.95, org.extraction + body.extraction));
        s.flow = flow;
        s.o2in = o2;
        s.need = need;
        s.uptake = up;
        if (flow > 1e-9) {
          o = o2 - up / flow;
          heatIn += up * 16;
          const made = muscleOf(org.kind) ? lactateMade(need, up, c.act[j]!) : 0;
          const sat = up / need;
          const burn = Math.min(0.7, lactateClearance(org.kind, body, c.act[j]!, sat) / flow) * la;
          l = Math.min(30, Math.max(0, la + made / flow - burn));
          s.lac = muscleOf(org.kind) ? Math.min(30, la + made / (PERMEABILITY * flow)) : l;
          w = wa + (up * 16) / (3.6 * flow);
          if (org.kind === 'skin') {
            const cool = skinCooling(body, flow, c.core, c.skinTemp);
            heatOut += cool;
            w = wa - cool / (3.6 * flow);
          }
        }
      }
      cF[to]! += flow;
      cO[to]! += flow * o;
      cL[to]! += flow * l;
      cW[to]! += flow * w;
    }
  }
  for (let j = 0; j < organs.length; j++) {
    const s = out.organs[j]!;
    if (s.flow === 0) s.need = organDemand(organs[j]!, body, c.act[j]!, c.hr, out.pa, c.need?.[organs[j]!.kind] ?? 1);
    s.sat = s.need > 0 ? s.uptake / s.need : 1;
  }
  coolingNeed(net, out, heatIn, heatOut, c.skinTemp);
  out.heatIn = heatIn;
  out.heatOut = heatOut;
  out.perf = performance(organs, out.organs, out.core, out.fuel, c.weight);
}

/** Skin has almost no oxygen need. Its job is heat, so its ring shows the heat balance. */
export function coolingNeed(net: Net, out: Snap, heatIn: number, heatOut: number, skinTemp: number): void {
  const cold = skinTemp < 29;
  for (let j = 0; j < net.organs.length; j++) {
    if (net.organs[j]!.kind !== 'skin') continue;
    const s = out.organs[j]!;
    s.sat = cold
      ? heatOut <= heatIn ? 1 : heatIn / Math.max(0.01, heatOut)
      : heatIn <= 0.01 ? 1 : Math.min(1, heatOut / heatIn);
  }
}

export function condFor(
  net: Net, int: Intensity, plan: Valves | undefined, extra: Partial<Cond> = {},
): Cond {
  const { organs, body } = net;
  const act = organs.map((o) => {
    const m = muscleOf(o.kind);
    return m ? int[m] ?? 0 : 0;
  });
  const valve = organs.map((o) => {
    const g = GROUP_OF[o.kind];
    return g ? plan?.[g] ?? 1 : 1;
  });
  const skinTemp = extra.skinTemp ?? body.skinTemp;
  return {
    hr: targetHr(body, effortOf(int)), act, valve, core: skinTemp < 29 ? 37 : 38.2,
    lac: Math.max(2, body.startLactate), o2: body.o2, fuel: 1, skinTemp, ...extra,
  };
}
