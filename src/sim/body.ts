import type { Body, Group, MuscleGroup, OrganKind, OrganSpec } from './types';

export const BODY: Body = {
  blood: 5.0, fixed: 2.6, ca: 0.002, cv: 0.1, stroke: 0.14, pvHalf: 4, o2: 0.2,
  hrMin: 65, hrMax: 185, hrTau: 5,
  wallVolume: 1, wallConductance: 1, bedVolume: 1, bedConductance: 1, extraction: 0,
  lactateUse: 1, cooling: 1, skinTemp: 32, heartO2: 1,
  startTemp: 37, startLactate: 1, startLegLactate: 1, glycogen: 1, breath: null,
};

/** Section 3.2 of the brief. Arms, torso and liver are derived from the same scale. */
export const ORGANS: Record<OrganKind, Omit<OrganSpec, 'id'>> = {
  brain: { kind: 'brain', gmax: 0.009, bedVolume: 0.08, demand: 0.05, extraction: 0.6 },
  cor: { kind: 'cor', gmax: 0.012, bedVolume: 0.05, demand: 0.1, extraction: 0.8 },
  leg: { kind: 'leg', gmax: 0.13, bedVolume: 0.22, demand: 1.15, extraction: 0.85 },
  arm: { kind: 'arm', gmax: 0.065, bedVolume: 0.11, demand: 0.55, extraction: 0.85 },
  torso: { kind: 'torso', gmax: 0.05, bedVolume: 0.1, demand: 0.4, extraction: 0.8 },
  gut: { kind: 'gut', gmax: 0.018, bedVolume: 0.2, demand: 0.05, extraction: 0.6 },
  liver: { kind: 'liver', gmax: 0.016, bedVolume: 0.16, demand: 0.03, extraction: 0.6 },
  skin: { kind: 'skin', gmax: 0.15, bedVolume: 0.06, demand: 0.005, extraction: 0.3 },
};

export const GROUP_OF: Record<OrganKind, Group | null> = {
  brain: null, cor: null, leg: 'legs', arm: 'arms', torso: 'torso', gut: 'gut', liver: 'liver', skin: 'skin',
};

export function muscleOf(kind: OrganKind): MuscleGroup | null {
  return kind === 'leg' ? 'legs' : kind === 'arm' ? 'arms' : kind === 'torso' ? 'torso' : null;
}

export const FAINT_PRESSURE = 55;
export const FAINT_SECONDS = 5;
export const MAX_TEMP = 40.5;

/** Vessel laws. One size up: 2× the flow, 1.41× the blood. */
export const conductance = (size: number, lengthCm: number): number =>
  (0.005 * 2 ** size) / (Math.max(1, lengthCm) / 100);
export const vesselVolume = (size: number, lengthCm: number): number =>
  (0.025 * 2 ** (size / 2) * lengthCm) / 100;
