/** Shared types for the simulation. Nothing in sim/ may touch the DOM. */

export type OrganKind = 'brain' | 'cor' | 'leg' | 'arm' | 'torso' | 'gut' | 'liver' | 'skin';
/** Valves are controlled per group, so both legs always share one valve setting. */
export type Group = 'legs' | 'arms' | 'torso' | 'gut' | 'liver' | 'skin';
export type MuscleGroup = 'legs' | 'arms' | 'torso';
export type Sport = 'walk' | 'run' | 'padel' | 'swim' | 'hyrox';

export interface OrganSpec {
  id: string;
  kind: OrganKind;
  gmax: number;
  bedVolume: number;
  /** O2 demand in L/min at intensity 1 (hard running). */
  demand: number;
  extraction: number;
}

export interface Body {
  blood: number;
  fixed: number;
  /** Compliances in L per mmHg. */
  ca: number;
  cv: number;
  /** Stroke factor: Q0 = HR × stroke × Pv / (Pv + pvHalf). */
  stroke: number;
  pvHalf: number;
  /** L of oxygen per L of blood leaving the lungs. */
  o2: number;
  hrMin: number;
  hrMax: number;
  hrTau: number;
  /** Multipliers on what vessels hold and conduct. */
  wallVolume: number;
  wallConductance: number;
  bedVolume: number;
  bedConductance: number;
  extraction: number;
  lactateUse: number;
  cooling: number;
  skinTemp: number;
  heartO2: number;
  startTemp: number;
  startLactate: number;
  startLegLactate: number;
  /** Glycogen at the start, 0..1. Fuel only matters where it can run low. */
  glycogen: number;
  /** Oxygen waves: depth 0..1 and period in seconds. */
  breath: { depth: number; period: number } | null;
}

export type Intensity = Partial<Record<MuscleGroup, number>>;

export interface RallySpec {
  /** Number of rallies and total work, so every seed asks for the same total. */
  count: number;
  work: number;
  rest: number;
  /** 0 = every rally equal, 1 = wildly different. */
  spread: number;
  hard: Intensity;
  easy: Intensity;
}

export interface Phase {
  id: string;
  name: string;
  /** Event seconds: at full power for work phases, literally for timed phases. */
  work: number;
  timed?: boolean;
  int: Intensity;
  /** How much each muscle group matters for the pace in this phase. Default 1. */
  weight?: Intensity;
  /** Seconds (real) for muscles to reach the new intensity. */
  ramp?: number;
  /** Multiplies the oxygen demand of non-muscle organs, e.g. a full gut. */
  need?: Partial<Record<OrganKind, number>>;
  random?: RallySpec;
  /** Surroundings: hot sun or cold water change the skin temperature. */
  skinTemp?: number;
  pose?: string;
}

export interface EventSpec {
  timeScale: number;
  phases: Phase[];
}

export type Sensor = 'pressure' | 'oxygen' | 'temp' | 'lactate' | 'heart' | 'phase';
export interface Rule {
  sensor: Sensor;
  /** Which organ the oxygen sensor listens to. */
  organ?: OrganKind;
  cmp: 'below' | 'above';
  value: number;
  act: { kind: 'valve'; group: Group; to: number } | { kind: 'heart'; shift: number };
  /** null: no separate release value, the rule lets go at the same value it fired at. */
  until: number | null;
}

export type Valves = Partial<Record<Group, number>>;
/** Valve settings per phase id; missing means fully open. Phases with the same id share a setting. */
export type Plan = Record<string, Valves>;

export interface VesselSpec {
  id: string;
  from: string;
  to: string;
  length: number;
  size: number;
}

export interface OrganSnap {
  flow: number;
  /** How well the need is met, 0..1. Oxygen for most organs, cooling for skin. */
  sat: number;
  need: number;
  uptake: number;
  o2in: number;
  open: number;
  valve: number;
  act: number;
  lac: number;
}

export interface Snap {
  t: number;
  phase: number;
  progress: number;
  hr: number;
  q: number;
  pa: number;
  pv: number;
  core: number;
  lac: number;
  fuel: number;
  perf: number;
  /** Heat made and heat removed, kJ per event minute. */
  heatIn: number;
  heatOut: number;
  /** Per vessel: signed flow (positive = from→to), O2 / lactate / warmth at both ends. */
  flow: Float32Array;
  o2a: Float32Array;
  o2b: Float32Array;
  warm: Float32Array;
  /** Per node pressure in mmHg. */
  np: Float32Array;
  organs: OrganSnap[];
  vesselVolume: number;
  bedVolume: number;
  free: number;
}

export type FailCause = 'pressure' | 'brain' | 'heart' | 'heat';
