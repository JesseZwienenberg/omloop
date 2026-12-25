import { conductance, vesselVolume } from './body';
import type { Body, OrganSpec, Snap, VesselSpec } from './types';

/**
 * A compiled network: vessels and capillary beds between the aorta port 'A' (index 0)
 * and the vena cava port 'V' (index 1).
 *
 * The network is linear, so it is solved once for a pressure difference of 1 between A and V.
 * Every real flow is that solution times (Pa − Pv).
 */
export class Net {
  readonly names: string[] = ['A', 'V'];
  readonly index = new Map<string, number>([['A', 0], ['V', 1]]);
  readonly vFrom: Int32Array;
  readonly vTo: Int32Array;
  readonly vG: Float64Array;
  readonly vVol: Float64Array;
  readonly oIn: Int32Array;
  readonly oOut: Int32Array;
  readonly nV: number;
  readonly nO: number;
  vesselVolume = 0;

  /** Unit solution: node potential (A = 1, V = 0) and flow per edge (vessels, then beds). */
  readonly u: Float64Array;
  readonly f: Float64Array;
  geq = 0;
  /** Node indices from high to low potential. */
  readonly order: Int32Array;
  /** Edges leaving each node in the direction of flow, in CSR form. */
  readonly outStart: Int32Array;
  readonly outEdge: Int32Array;
  readonly eFrom: Int32Array;
  readonly eTo: Int32Array;
  private readonly m: Float64Array;
  private readonly rhs: Float64Array;
  private readonly live: Uint8Array;

  constructor(readonly vessels: VesselSpec[], readonly organs: OrganSpec[], readonly body: Body) {
    const node = (name: string): number => {
      let i = this.index.get(name);
      if (i === undefined) {
        i = this.names.length;
        this.names.push(name);
        this.index.set(name, i);
      }
      return i;
    };
    this.nV = vessels.length;
    this.nO = organs.length;
    this.oIn = Int32Array.from(organs, (o) => node(o.id + '.i'));
    this.oOut = Int32Array.from(organs, (o) => node(o.id + '.o'));
    this.vFrom = Int32Array.from(vessels, (v) => node(v.from));
    this.vTo = Int32Array.from(vessels, (v) => node(v.to));
    this.vG = new Float64Array(this.nV);
    this.vVol = new Float64Array(this.nV);
    this.resize();
    const n = this.names.length;
    const e = this.nV + this.nO;
    this.u = new Float64Array(n);
    this.f = new Float64Array(e);
    this.order = new Int32Array(n);
    this.outStart = new Int32Array(n + 1);
    this.outEdge = new Int32Array(e);
    this.eFrom = new Int32Array(e);
    this.eTo = new Int32Array(e);
    this.eFrom.set(this.vFrom);
    this.eFrom.set(this.oIn, this.nV);
    this.eTo.set(this.vTo);
    this.eTo.set(this.oOut, this.nV);
    this.m = new Float64Array(n * n);
    this.rhs = new Float64Array(n);
    this.live = new Uint8Array(n);
    this.findLive();
  }

  /** Recompute conductances and volumes after sizes changed. */
  resize(): void {
    let total = 0;
    for (let i = 0; i < this.nV; i++) {
      const v = this.vessels[i]!;
      this.vG[i] = conductance(v.size, v.length) * this.body.wallConductance;
      this.vVol[i] = vesselVolume(v.size, v.length) * this.body.wallVolume;
      total += this.vVol[i]!;
    }
    this.vesselVolume = total;
  }

  /** Nodes on a path that touches A or V. Others would make the matrix singular. */
  private findLive(): void {
    const { live, eFrom, eTo } = this;
    live[0] = live[1] = 1;
    for (let changed = true; changed; ) {
      changed = false;
      for (let e = 0; e < eFrom.length; e++) {
        const a = eFrom[e]!;
        const b = eTo[e]!;
        if (live[a] !== live[b]) {
          live[a] = live[b] = 1;
          changed = true;
        }
      }
    }
  }

  /** Solve for unit pressure. `bedG` holds the conductance of each organ bed. */
  solve(bedG: ArrayLike<number>): void {
    const { m, rhs, u, f, nV, eFrom, eTo, live } = this;
    const n = u.length;
    m.fill(0);
    rhs.fill(0);
    const E = f.length;
    for (let e = 0; e < E; e++) {
      const g = e < nV ? this.vG[e]! : bedG[e - nV]!;
      const a = eFrom[e]!;
      const b = eTo[e]!;
      if (a === b) continue;
      m[a * n + a]! += g;
      m[b * n + b]! += g;
      if (a > 1 && b > 1) {
        if (a > b) m[a * n + b]! -= g;
        else m[b * n + a]! -= g;
      }
      if (a === 0 && b > 1) rhs[b]! += g;
      if (b === 0 && a > 1) rhs[a]! += g;
    }
    // Cholesky on the unknown nodes 2..n−1, lower triangle.
    for (let i = 2; i < n; i++) {
      m[i * n + i]! += live[i] ? 1e-10 : 1;
      for (let j = 2; j <= i; j++) {
        let s = m[i * n + j]!;
        for (let k = 2; k < j; k++) s -= m[i * n + k]! * m[j * n + k]!;
        m[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-14)) : s / m[j * n + j]!;
      }
    }
    for (let i = 2; i < n; i++) {
      let s = rhs[i]!;
      for (let k = 2; k < i; k++) s -= m[i * n + k]! * rhs[k]!;
      rhs[i] = s / m[i * n + i]!;
    }
    for (let i = n - 1; i > 1; i--) {
      let s = rhs[i]!;
      for (let k = i + 1; k < n; k++) s -= m[k * n + i]! * rhs[k]!;
      rhs[i] = s / m[i * n + i]!;
    }
    u.set(rhs);
    u[0] = 1;
    u[1] = 0;
    let geq = 0;
    for (let e = 0; e < E; e++) {
      const g = e < nV ? this.vG[e]! : bedG[e - nV]!;
      const a = eFrom[e]!;
      const b = eTo[e]!;
      let x = g * (u[a]! - u[b]!);
      if (Math.abs(x) < 1e-7) x = 0;
      f[e] = x;
      if (a === 0) geq += x;
      if (b === 0) geq -= x;
    }
    this.geq = Math.max(0, geq);
    this.sort();
  }

  private sort(): void {
    const { order, u, outStart, outEdge, f, eFrom, eTo } = this;
    const n = u.length;
    for (let i = 0; i < n; i++) order[i] = i;
    // insertion sort: stable, deterministic and quick for small, mostly sorted lists
    for (let i = 1; i < n; i++) {
      const x = order[i]!;
      const k = u[x]!;
      let j = i - 1;
      while (j >= 0 && u[order[j]!]! < k) {
        order[j + 1] = order[j]!;
        j--;
      }
      order[j + 1] = x;
    }
    outStart.fill(0);
    for (let e = 0; e < f.length; e++) if (f[e] !== 0) outStart[(f[e]! > 0 ? eFrom[e]! : eTo[e]!) + 1]!++;
    for (let i = 0; i < n; i++) outStart[i + 1]! += outStart[i]!;
    const at = outStart.slice(0, n);
    for (let e = 0; e < f.length; e++) if (f[e] !== 0) outEdge[at[f[e]! > 0 ? eFrom[e]! : eTo[e]!]!++] = e;
  }

  /** Blood can travel from A through at least one bed to V. */
  get closed(): boolean {
    return this.geq > 1e-6;
  }
}

/**
 * Steady pressures for a solved network. `free` is the blood left to create pressure.
 * Heart output falls and network flow rises with Pa, so there is exactly one crossing.
 */
export function steadyPressure(body: Body, geq: number, free: number, hr: number): { pa: number; pv: number; q: number } {
  if (free <= 0) return { pa: 0, pv: 0, q: 0 };
  let lo = 0;
  let hi = free / body.ca;
  let pa = 0;
  let pv = 0;
  let q = 0;
  for (let i = 0; i < 48; i++) {
    pa = (lo + hi) / 2;
    pv = (free - body.ca * pa) / body.cv;
    q = heartOutput(body, hr, pa, pv);
    if (q > geq * (pa - pv)) lo = pa;
    else hi = pa;
  }
  return { pa, pv, q: Math.max(0, geq * (pa - pv)) };
}

export function heartOutput(body: Body, hr: number, pa: number, pv: number): number {
  const q0 = (hr * body.stroke * pv) / (pv + body.pvHalf);
  return Math.min(1.1 * q0, Math.max(0, q0 * (1 - (pa - 100) / 120)));
}

export function emptySnap(net: Net): Snap {
  const v = net.nV;
  return {
    t: 0, phase: 0, progress: 0, hr: 65, q: 0, pa: 0, pv: 0, core: 37, lac: 1, fuel: 1, perf: 0, heatIn: 0, heatOut: 0,
    flow: new Float32Array(v), o2a: new Float32Array(v), o2b: new Float32Array(v), warm: new Float32Array(v),
    np: new Float32Array(net.names.length),
    organs: net.organs.map(() => ({ flow: 0, sat: 0, need: 0, uptake: 0, o2in: 0, open: 0, valve: 1, act: 0, lac: 1 })),
    vesselVolume: 0, bedVolume: 0, free: 0,
  };
}
