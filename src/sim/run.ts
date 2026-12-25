import { FAINT_PRESSURE, FAINT_SECONDS, GROUP_OF, MAX_TEMP, muscleOf } from './body';
import { emptySnap, Net } from './net';
import {
  BASE_CLEARANCE, effortOf, lactateClearance, lactateMade, opening, organDemand, PERMEABILITY, performance,
  skinCooling, smooth, targetHr,
} from './physio';
import { Rng } from './rng';
import { condFor, coolingNeed, steady } from './steady';
import type { EventSpec, FailCause, Group, Intensity, Plan, Rule, Snap } from './types';

export const DT = 1 / 30;
const O2_LAG = 1.2;
const VALVE_LAG = 0.6;
/** Nerves act on what they felt this long ago. */
export const NERVE_DELAY = 0.7;
const DILUTION = 5;
const MIN_SPEED = 0.2;

export interface Segment {
  phase: number;
  int: Intensity;
  work: number;
  timed: boolean;
  ramp: number;
  label: string;
  hard: boolean;
}

export interface RunLog {
  t: number;
  kind: 'phase' | 'rule-on' | 'rule-off' | 'trouble' | 'fail' | 'finish';
  index: number;
  text?: string;
}

/** Turn an event into a fixed list of segments. Random phases draw from the seed here and nowhere else. */
export function segmentsOf(event: EventSpec, seed: number): Segment[] {
  const rng = new Rng(seed);
  const out: Segment[] = [];
  event.phases.forEach((p, phase) => {
    if (!p.random) {
      const eff = effortOf(p.int);
      out.push({ phase, int: p.int, work: p.work, timed: !!p.timed, ramp: p.ramp ?? 3, label: p.name, hard: eff > 0.5 });
      return;
    }
    const r = p.random;
    const share = (n: number): number[] => {
      const w = Array.from({ length: n }, () => Math.exp(rng.range(-1, 1) * r.spread));
      const sum = w.reduce((a, b) => a + b, 0);
      return w.map((x) => x / sum);
    };
    const work = share(r.count);
    const rest = share(r.count);
    for (let i = 0; i < r.count; i++) {
      out.push({ phase, int: r.easy, work: rest[i]! * r.rest, timed: true, ramp: 0.6, label: 'Between points', hard: false });
      out.push({ phase, int: r.hard, work: work[i]! * r.work, timed: false, ramp: 0.6, label: 'Rally', hard: true });
    }
  });
  return out;
}

export interface RunOptions {
  plan: Plan;
  rules: Rule[];
  seed: number;
  dt?: number;
  record?: boolean;
}

export class Run {
  readonly dt: number;
  readonly segs: Segment[];
  readonly totalWork: number;
  t = 0;
  seg = 0;
  private segWork = 0;
  private doneWork = 0;
  done = false;
  finished = false;
  fail: FailCause | null = null;
  /** Joules of heart work. */
  energy = 0;

  va: number;
  vv: number;
  hr: number;
  core: number;
  lac: number;
  glycogen: number;
  pa = 0;
  pv = 0;
  q = 0;
  perf = 1;
  heatIn = 0;
  heatOut = 0;
  bedVol = 0;
  /** Liver and gut feeding sugar into the blood, 0..1. */
  sugar = 0;

  readonly act: Float64Array;
  readonly valve: Float64Array;
  readonly sat: Float64Array;
  readonly muscleLac: Float64Array;
  private readonly bedG: Float64Array;
  private readonly solvedG: Float64Array;
  private readonly open: Float64Array;
  private readonly bedO: Float64Array;
  private readonly bedL: Float64Array;
  private readonly cellStart: Int32Array;
  private readonly cO: Float64Array;
  private readonly cL: Float64Array;
  private readonly nO: Float64Array;
  private readonly nL: Float64Array;
  private readonly nF: Float64Array;
  private readonly satSum: Float64Array;

  readonly ruleOn: boolean[];
  private readonly sensed: Float64Array[];
  private sensedAt = 0;
  hrShift = 0;
  private lowP = 0;
  private lowBrain = 0;
  private lowHeart = 0;
  private trouble = 0;
  /** Seconds of real time until things first went wrong, or -1. */
  firstTrouble = -1;
  readonly log: RunLog[] = [];
  readonly frames: Snap[] = [];
  private nextFrame = 0;
  private readonly hasSkin: boolean;
  private readonly target: (number | undefined)[];
  private readonly live: Snap;

  constructor(readonly net: Net, readonly event: EventSpec, readonly opt: RunOptions) {
    const { body, organs } = net;
    this.dt = opt.dt ?? DT;
    this.segs = segmentsOf(event, opt.seed);
    this.totalWork = this.segs.reduce((a, s) => a + s.work, 0);
    const n = organs.length;
    this.act = new Float64Array(n);
    this.valve = new Float64Array(n);
    this.sat = new Float64Array(n).fill(1);
    this.satSum = new Float64Array(n);
    this.muscleLac = new Float64Array(n).fill(body.startLactate);
    this.bedG = new Float64Array(n);
    this.solvedG = new Float64Array(n).fill(-1);
    this.open = new Float64Array(n);
    this.bedO = new Float64Array(n);
    this.bedL = new Float64Array(n);
    this.nO = new Float64Array(net.names.length);
    this.nL = new Float64Array(net.names.length);
    this.nF = new Float64Array(net.names.length);
    this.hr = body.hrMin + 8;
    this.core = body.startTemp;
    this.lac = body.startLactate;
    this.glycogen = body.glycogen;
    this.hasSkin = organs.some((o) => o.kind === 'skin');
    this.ruleOn = opt.rules.map(() => false);
    this.target = new Array(6).fill(undefined);
    this.live = emptySnap(net);

    this.cellStart = new Int32Array(net.nV + 1);
    for (let i = 0; i < net.nV; i++)
      this.cellStart[i + 1] = this.cellStart[i]! + Math.min(14, Math.max(2, Math.round(net.vessels[i]!.length / 5)));
    this.cO = new Float64Array(this.cellStart[net.nV]!);
    this.cL = new Float64Array(this.cellStart[net.nV]!).fill(this.lac);

    // Start from the resting steady state of this design with the first valve plan.
    const c = condFor(net, {}, opt.plan[event.phases[0]!.id], { hr: this.hr, core: this.core, lac: this.lac });
    for (let i = 0; i < n; i++) {
      this.valve[i] = c.valve[i]!;
      if (organs[i]!.kind === 'leg') this.muscleLac[i] = body.startLegLactate;
    }
    const s = steady(net, c);
    for (let i = 0; i < net.nV; i++) this.cO.fill(s.o2a[i]!, this.cellStart[i]!, this.cellStart[i + 1]!);
    for (let i = 0; i < n; i++) {
      const o = s.organs[i]!;
      this.bedO[i] = o.flow > 0 ? o.o2in - o.uptake / o.flow : 0;
      this.bedL[i] = this.lac;
      this.sat[i] = Math.min(1, o.sat);
      this.open[i] = o.open;
      this.flowNow[i] = o.flow;
      this.o2In[i] = o.o2in;
      this.upNow[i] = o.uptake;
      this.needNow[i] = o.need;
    }
    this.pa = s.pa;
    this.pv = s.pv;
    this.va = body.ca * s.pa;
    this.vv = s.free - this.va;
    this.bedVol = s.bedVolume;
    this.sensed = Array.from({ length: Math.max(1, Math.round(NERVE_DELAY / this.dt)) }, () => this.sense());
    this.log.push({ t: 0, kind: 'phase', index: 0 });
    if (opt.record) this.frames.push(this.snapshot());
  }

  get segment(): Segment {
    return this.segs[Math.min(this.seg, this.segs.length - 1)]!;
  }
  get phase(): number {
    return this.segment.phase;
  }
  get skinTemp(): number {
    return this.event.phases[this.phase]!.skinTemp ?? this.net.body.skinTemp;
  }
  get progress(): number {
    return this.totalWork > 0 ? Math.min(1, this.doneWork / this.totalWork) : 1;
  }
  /** Event clock in seconds. */
  get eventTime(): number {
    return this.t * this.event.timeScale;
  }
  get fuel(): number {
    return 0.5 + 0.5 * smooth(0, 0.18, this.glycogen + 0.1 * this.sugar);
  }
  averageSat(i: number): number {
    return this.t > 0 ? this.satSum[i]! / this.t : 1;
  }

  /** One reading of every rule's sensor. */
  private sense(): Float64Array {
    return Float64Array.from(this.opt.rules, (r) => {
      switch (r.sensor) {
        case 'pressure': return this.pa;
        case 'temp': return this.core;
        case 'lactate': return this.lac;
        case 'heart': return this.hr;
        case 'phase': return this.phase + 1;
        case 'oxygen': {
          let m = 100;
          this.net.organs.forEach((o, i) => {
            if (o.kind === (r.organ ?? 'brain')) m = Math.min(m, this.sat[i]! * 100);
          });
          return m;
        }
      }
    });
  }

  private reflexes(): void {
    const { rules, plan } = this.opt;
    const groups: Group[] = ['legs', 'arms', 'torso', 'gut', 'liver', 'skin'];
    const base = plan[this.event.phases[this.phase]!.id];
    for (let i = 0; i < 6; i++) this.target[i] = undefined;
    this.hrShift = 0;
    if (rules.length) {
      const felt = this.sensed[this.sensedAt]!;
      this.sensed[this.sensedAt] = this.sense();
      this.sensedAt = (this.sensedAt + 1) % this.sensed.length;
      let heartTaken = false;
      for (let i = 0; i < rules.length; i++) {
        const r = rules[i]!;
        const x = felt[i]!;
        const hit = r.cmp === 'below' ? x < r.value : x > r.value;
        const release = r.until ?? r.value;
        const free = r.cmp === 'below' ? x >= release : x <= release;
        const was = this.ruleOn[i]!;
        const now = was ? !free || hit : hit;
        if (now !== was) {
          this.ruleOn[i] = now;
          this.log.push({ t: this.t, kind: now ? 'rule-on' : 'rule-off', index: i });
        }
        if (!now) continue;
        // Rule order is priority: the first active rule owns its valve.
        if (r.act.kind === 'heart') {
          if (!heartTaken) this.hrShift = r.act.shift;
          heartTaken = true;
        } else {
          const g = groups.indexOf(r.act.group);
          if (this.target[g] === undefined) this.target[g] = r.act.to;
        }
      }
    }
    const k = 1 - Math.exp(-this.dt / VALVE_LAG);
    this.net.organs.forEach((o, i) => {
      const g = GROUP_OF[o.kind];
      if (!g) return;
      const want = this.target[groups.indexOf(g)] ?? base?.[g] ?? 1;
      this.valve[i]! += (want - this.valve[i]!) * k;
    });
  }

  step(): void {
    if (this.done) return;
    const { net, dt } = this;
    const { body, organs } = net;
    const min = dt / 60;
    const seg = this.segment;
    const need = this.event.phases[seg.phase]!.need;

    // 1. what the athlete asks for
    this.reflexes();
    const ka = 1 - Math.exp(-dt / Math.max(0.1, seg.ramp * 0.6));
    for (let i = 0; i < organs.length; i++) {
      const m = muscleOf(organs[i]!.kind);
      if (m) this.act[i]! += ((seg.int[m] ?? 0) - this.act[i]!) * ka;
    }
    const wantHr = targetHr(body, effortOf(seg.int)) + this.hrShift;
    this.hr += (wantHr - this.hr) * (1 - Math.exp(-dt / body.hrTau));

    // 2. beds open and close; the difference in blood comes from the venous side first
    let bedVol = 0;
    let stale = false;
    for (let i = 0; i < organs.length; i++) {
      const o = organs[i]!;
      const op = opening(o.kind, this.valve[i]!, this.act[i]!);
      this.open[i] = op;
      this.bedG[i] = o.gmax * body.bedConductance * op;
      bedVol += o.bedVolume * body.bedVolume * op;
      if (Math.abs(this.bedG[i]! - this.solvedG[i]!) > 0.001 * o.gmax) stale = true;
    }
    if (stale) {
      net.solve(this.bedG);
      this.solvedG.set(this.bedG);
    }
    const total = Math.max(0, body.blood - body.fixed - net.vesselVolume - bedVol);
    this.vv = total - this.va;
    if (this.vv < 0) {
      this.va = total;
      this.vv = 0;
    }
    this.bedVol = bedVol;

    // 3. the pump, implicit in Va so it stays stable for any network
    const pv = this.vv / body.cv;
    const q0 = (this.hr * body.stroke * pv) / (pv + body.pvHalf);
    const g = net.geq;
    let va = (this.va + min * (q0 * (1 + 100 / 120) + g * pv)) / (1 + (min * (g + q0 / 120)) / body.ca);
    let q = q0 * (1 - (va / body.ca - 100) / 120);
    if (q < 0 || q > 1.1 * q0) {
      q = q < 0 ? 0 : 1.1 * q0;
      va = (this.va + min * (q + g * pv)) / (1 + (min * g) / body.ca);
    }
    this.va = Math.min(total, Math.max(0, va));
    this.vv = total - this.va;
    this.pa = this.va / body.ca;
    this.pv = this.vv / body.cv;
    this.q = q;

    // 4. cargo
    this.transport(min, need);

    // 5. slow stores run on event time
    const slow = min * this.event.timeScale;
    // without skin in play there is no way to lose heat, so it is left out of those events
    if (this.hasSkin) this.core += (slow * (this.heatIn - this.heatOut)) / 260;
    this.lac = Math.max(0.5, this.lac + (slow * (this.lacFlux - BASE_CLEARANCE * body.lactateUse * this.lac)) / DILUTION);
    this.glycogen = Math.max(0, this.glycogen - slow * this.burn * (1 - 0.6 * this.sugar));
    this.energy += this.pa * this.q * 0.13332 * slow;

    // 6. power and distance
    this.perf = this.power();
    const speed = seg.timed ? 1 : Math.max(MIN_SPEED, this.perf);
    const advance = Math.min(dt * this.event.timeScale * speed, seg.work - this.segWork);
    this.segWork += advance;
    this.doneWork += advance;
    this.t += dt;
    for (let i = 0; i < organs.length; i++) this.satSum[i]! += this.sat[i]! * dt;
    if (this.segWork >= seg.work - 1e-9) {
      this.segWork = 0;
      this.seg++;
      if (this.seg >= this.segs.length) {
        this.finished = this.done = true;
        this.log.push({ t: this.t, kind: 'finish', index: 0 });
      } else if (this.segment.phase !== seg.phase) {
        this.log.push({ t: this.t, kind: 'phase', index: this.segment.phase });
      }
    }
    this.watch();
    if (this.opt.record && (this.t >= this.nextFrame || this.done)) {
      this.nextFrame = this.t + 0.2;
      this.frames.push(this.snapshot());
    }
  }

  private lacFlux = 0;
  private burn = 0;

  private transport(min: number, need: Partial<Record<string, number>> | undefined): void {
    const { net, cO, cL, nO, nL, nF, cellStart } = this;
    const { body, organs, order, outStart, outEdge, eFrom, eTo, f, nV } = net;
    const dp = Math.max(0, this.pa - this.pv);
    const b = body.breath;
    const lung = body.o2 * (b ? 1 - b.depth * (0.5 - 0.5 * Math.cos((2 * Math.PI * this.t) / b.period)) : 1);
    const slow = min * this.event.timeScale;
    nO.fill(0);
    nL.fill(0);
    nF.fill(0);
    let heatIn = 0;
    let heatOut = 0;
    let flux = 0;
    let burn = 0;
    let sugar = 0;
    for (let i = 0; i < organs.length; i++) this.flowNow[i] = 0;
    for (let k = 0; k < order.length; k++) {
      const i = order[k]!;
      if (i !== 0 && nF[i]! <= 0) continue;
      const o2 = i === 0 ? lung : nO[i]! / nF[i]!;
      const la = i === 0 ? this.lac : nL[i]! / nF[i]!;
      for (let p = outStart[i]!; p < outStart[i + 1]!; p++) {
        const e = outEdge[p]!;
        const fwd = f[e]! > 0;
        const flow = Math.abs(f[e]!) * dp;
        const to = fwd ? eTo[e]! : eFrom[e]!;
        let o = o2;
        let l = la;
        if (e < nV) {
          const a = cellStart[e]!;
          const z = cellStart[e + 1]!;
          const lam = (flow * min * (z - a)) / net.vVol[e]!;
          const d = 1 / (1 + lam);
          if (fwd)
            for (let x = a; x < z; x++) {
              cO[x] = o = (cO[x]! + lam * o) * d;
              cL[x] = l = (cL[x]! + lam * l) * d;
            }
          else
            for (let x = z - 1; x >= a; x--) {
              cO[x] = o = (cO[x]! + lam * o) * d;
              cL[x] = l = (cL[x]! + lam * l) * d;
            }
        } else {
          const j = e - nV;
          const org = organs[j]!;
          const act = this.act[j]!;
          const muscle = muscleOf(org.kind);
          const want = organDemand(org, body, act, this.hr, this.pa, need?.[org.kind] ?? 1);
          const up = Math.min(want, flow * o2 * Math.min(0.95, org.extraction + body.extraction));
          this.flowNow[j] = flow;
          this.o2In[j] = o2;
          this.upNow[j] = up;
          this.needNow[j] = want;
          heatIn += up * 16;
          if (org.kind === 'skin') heatOut += skinCooling(body, flow, this.core, this.skinTemp);
          let after = la;
          if (flow > 1e-9) {
            const clear = Math.min(0.7 * flow, lactateClearance(org.kind, body, act, this.sat[j]!));
            flux -= clear * la;
            after -= (clear * la) / flow;
            if (muscle) {
              const vol = (1.4 * org.demand) / 1.15;
              const a = slow / vol;
              const kf = PERMEABILITY * flow;
              this.muscleLac[j] = Math.min(32, (this.muscleLac[j]! + a * (lactateMade(want, up, act) + kf * la)) / (1 + a * kf));
              const e2 = kf * (this.muscleLac[j]! - la);
              flux += e2;
              after += e2 / flow;
            }
            const vb = Math.max(1e-3, org.bedVolume * body.bedVolume * this.open[j]!);
            const lam = (flow * min) / vb;
            this.bedO[j] = o = (this.bedO[j]! + lam * (o2 - up / flow)) / (1 + lam);
            this.bedL[j] = l = (this.bedL[j]! + lam * Math.max(0, after)) / (1 + lam);
          }
          if (org.kind === 'liver') sugar += 0.55 * Math.min(1, flow / 0.7);
          if (org.kind === 'gut') sugar += 0.45 * Math.min(1, flow / 0.9);
        }
        nF[to]! += flow;
        nO[to]! += flow * o;
        nL[to]! += flow * l;
      }
    }
    const ko = 1 - Math.exp(-this.dt / O2_LAG);
    for (let j = 0; j < organs.length; j++) {
      const org = organs[j]!;
      const m = muscleOf(org.kind);
      if (this.flowNow[j]! <= 1e-9) {
        this.needNow[j] = organDemand(org, body, this.act[j]!, this.hr, this.pa, need?.[org.kind] ?? 1);
        this.upNow[j] = 0;
        this.o2In[j] = 0;
        if (m) this.muscleLac[j] = Math.min(32, this.muscleLac[j]! + (slow * lactateMade(this.needNow[j]!, 0, this.act[j]!)) / 2);
      }
      if (m) burn += (org.demand * this.act[j]! * Math.max(0.5, this.act[j]!)) / (2.3 * 90);
      const s = this.needNow[j]! > 0 ? this.upNow[j]! / this.needNow[j]! : 1;
      this.sat[j]! += (s - this.sat[j]!) * ko;
    }
    this.heatIn = heatIn;
    this.heatOut = heatOut;
    this.lacFlux = flux;
    this.burn = burn;
    this.sugar = Math.min(1, sugar);
  }
  readonly flowNow = new Float64Array(24);
  private readonly o2In = new Float64Array(24);
  private readonly upNow = new Float64Array(24);
  readonly needNow = new Float64Array(24);

  private power(): number {
    const s = this.live;
    for (let i = 0; i < s.organs.length; i++) {
      const o = s.organs[i]!;
      o.act = this.act[i]!;
      o.sat = this.sat[i]!;
      o.lac = this.muscleLac[i]!;
    }
    return performance(this.net.organs, s.organs, this.core, this.fuel, this.event.phases[this.phase]!.weight);
  }

  /** The only ways a run can end early (section 3.5). */
  private watch(): void {
    const { organs } = this.net;
    this.lowP = this.pa < FAINT_PRESSURE ? this.lowP + this.dt : Math.max(0, this.lowP - 2 * this.dt);
    let brain = 1;
    let heart = 1;
    let worst = 1;
    for (let i = 0; i < organs.length; i++) {
      const k = organs[i]!.kind;
      if (k === 'brain') brain = this.sat[i]!;
      if (k === 'cor') heart = this.sat[i]!;
      if (k !== 'skin' && (this.act[i]! > 0.3 || !muscleOf(k))) worst = Math.min(worst, this.sat[i]!);
    }
    this.lowBrain = brain < 0.65 ? this.lowBrain + this.dt : Math.max(0, this.lowBrain - this.dt);
    this.lowHeart = heart < 0.6 ? this.lowHeart + this.dt : Math.max(0, this.lowHeart - this.dt);
    const bad = worst < 0.6 || this.pa < 65 || this.core > 39.4 || this.core < 35.6;
    this.trouble = bad ? this.trouble + this.dt : 0;
    if (this.firstTrouble < 0 && this.trouble > 1.5) {
      this.firstTrouble = this.t - 1.5;
      this.log.push({ t: this.firstTrouble, kind: 'trouble', index: 0 });
    }
    if (this.done) return;
    const cause: FailCause | null =
      this.core >= MAX_TEMP ? 'heat'
        : this.lowP >= FAINT_SECONDS ? 'pressure'
          : this.lowBrain >= FAINT_SECONDS ? 'brain'
            : this.lowHeart >= FAINT_SECONDS ? 'heart' : null;
    if (cause) {
      this.fail = cause;
      this.done = true;
      this.log.push({ t: this.t, kind: 'fail', index: 0, text: cause });
    }
  }
  /** How close to fainting, 0..1. */
  get danger(): number {
    return Math.min(1, Math.max(this.lowP, this.lowBrain, this.lowHeart) / FAINT_SECONDS);
  }

  /** Copy the current state for the renderer, the recorder and the diagnosis. */
  snapshot(out: Snap = emptySnap(this.net)): Snap {
    const { net, cellStart } = this;
    const dp = Math.max(0, this.pa - this.pv);
    out.t = this.t;
    out.phase = this.phase;
    out.progress = this.progress;
    out.hr = this.hr;
    out.q = this.q;
    out.pa = this.pa;
    out.pv = this.pv;
    out.core = this.core;
    out.lac = this.lac;
    out.fuel = this.fuel;
    out.perf = this.perf;
    out.heatIn = this.heatIn;
    out.heatOut = this.heatOut;
    out.vesselVolume = net.vesselVolume;
    out.bedVolume = this.bedVol;
    out.free = this.va + this.vv;
    for (let i = 0; i < net.names.length; i++) out.np[i] = this.pv + net.u[i]! * dp;
    for (let i = 0; i < net.nV; i++) {
      out.flow[i] = net.f[i]! * dp;
      out.o2a[i] = this.cO[cellStart[i]!]!;
      out.o2b[i] = this.cO[cellStart[i + 1]! - 1]!;
      out.warm[i] = 0;
    }
    for (let i = 0; i < net.nO; i++) {
      const o = out.organs[i]!;
      o.flow = this.flowNow[i]!;
      o.sat = this.sat[i]!;
      o.need = this.needNow[i]!;
      o.uptake = this.upNow[i]!;
      o.o2in = this.o2In[i]!;
      o.open = this.open[i]!;
      o.valve = this.valve[i]!;
      o.act = this.act[i]!;
      o.lac = this.muscleLac[i]!;
    }
    this.warmth(out);
    coolingNeed(net, out, this.heatIn, this.heatOut, this.skinTemp);
    return out;
  }

  /** Extra heat carried by the blood in each vessel, for the heat lens only. */
  private warmth(out: Snap): void {
    const { net } = this;
    const { order, outStart, outEdge, eTo, eFrom, f, nV } = net;
    const w = this.nO.fill(0);
    const fl = this.nF.fill(0);
    for (let k = 0; k < order.length; k++) {
      const i = order[k]!;
      const x = fl[i]! > 0 ? w[i]! / fl[i]! : 0;
      for (let p = outStart[i]!; p < outStart[i + 1]!; p++) {
        const e = outEdge[p]!;
        const to = f[e]! > 0 ? eTo[e]! : eFrom[e]!;
        const flow = Math.abs(f[e]!);
        let y = x;
        if (e < nV) out.warm[e] = x;
        else {
          const j = e - nV;
          const real = this.flowNow[j]!;
          if (real > 1e-6) {
            y += (this.upNow[j]! * 16) / (3.6 * real);
            if (net.organs[j]!.kind === 'skin') y -= skinCooling(net.body, real, this.core, this.skinTemp) / (3.6 * real);
          }
        }
        fl[to]! += flow;
        w[to]! += flow * y;
      }
    }
  }

  /** Run to the end. Guarded so a stuck design still terminates. */
  finish(maxSeconds = 1200): this {
    while (!this.done && this.t < maxSeconds) this.step();
    return this;
  }
}
