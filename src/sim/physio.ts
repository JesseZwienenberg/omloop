import { muscleOf } from './body';
import type { Body, Intensity, OrganKind, OrganSpec, OrganSnap } from './types';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export { smooth };

/** Muscles close down when they rest; other organs only follow their valve. */
export function opening(kind: OrganKind, valve: number, activity: number): number {
  return muscleOf(kind) ? valve * (0.15 + 0.85 * Math.min(1, activity)) : valve;
}

export function organDemand(
  o: OrganSpec, body: Body, activity: number, hr: number, pa: number, need: number,
): number {
  if (muscleOf(o.kind)) return o.demand * Math.max(0.04, activity);
  if (o.kind === 'cor') return o.demand * body.heartO2 * (hr / 180) * (0.5 + (0.5 * Math.max(40, pa)) / 100);
  return o.demand * need;
}

/** kJ per minute removed by one skin patch. */
export function skinCooling(body: Body, flow: number, core: number, skinTemp: number): number {
  if (flow <= 1e-6) return 0;
  const c = 3.6 * flow;
  return c * (1 - Math.exp(-4 / c)) * (core - skinTemp) * (core > skinTemp ? body.cooling : 1);
}

export function tempFactor(core: number): number {
  return (1 - 0.6 * smooth(39, 40.6, core)) * (1 - 0.45 * smooth(36.4, 34.6, core));
}

/** Power of a muscle relative to what is asked of it. */
export function musclePower(sat: number, localLactate: number, fuel: number, core: number): number {
  const anaerobic = 0.5 * (1 - smooth(4, 15, localLactate));
  const fresh = 1 - 0.5 * smooth(6, 20, localLactate);
  return (sat + (1 - sat) * anaerobic) * fresh * fuel * tempFactor(core);
}

/** Lactate (mmol) that appears per litre of missing oxygen: 4.5 mmol/L in 5 L of blood. */
export const LACTATE_PER_L = 22.5;
/** mmol/min produced by a muscle. Very hard efforts leak some even when oxygen is met. */
export function lactateMade(demand: number, uptake: number, activity: number): number {
  return LACTATE_PER_L * (Math.max(0, demand - uptake) * 0.6 + demand * 0.12 * Math.max(0, activity - 0.8));
}
/** L/min of blood that an organ can clear of lactate. */
export function lactateClearance(kind: OrganKind, body: Body, activity: number, sat: number): number {
  const m = body.lactateUse;
  if (kind === 'cor') return 0.65 * m;
  if (kind === 'liver') return 0.9 * m;
  if (muscleOf(kind)) return activity < 0.55 && sat > 0.9 ? 0.3 * m * (activity > 0.08 ? 1 : 0.4) : 0;
  return 0;
}
/** How easily lactate leaves a muscle for the blood passing through it. */
export const PERMEABILITY = 0.5;
/** Lactate the rest of the body burns by itself, L/min of blood cleared. */
export const BASE_CLEARANCE = 0.22;

export function effortOf(int: Intensity): number {
  const x = (int.legs ?? 0) * 2.3 + (int.arms ?? 0) * 1.1 + (int.torso ?? 0) * 0.4;
  return Math.min(1, x / 2.3);
}
export function targetHr(body: Body, effort: number): number {
  return body.hrMin + (body.hrMax - body.hrMin) * Math.min(1, effort) ** 0.85;
}

/** Share of the asked power that the working muscles deliver. */
export function performance(organs: OrganSpec[], snaps: OrganSnap[], core: number, fuel: number, weight?: Intensity): number {
  let w = 0;
  let p = 0;
  for (let i = 0; i < organs.length; i++) {
    const o = organs[i]!;
    const s = snaps[i]!;
    const m = muscleOf(o.kind);
    if (!m || s.act < 0.05) continue;
    const k = o.demand * s.act * (weight?.[m] ?? 1);
    w += k;
    p += k * musclePower(s.sat, s.lac, fuel, core);
  }
  return w > 0 ? p / w : 1;
}
