import { ORGANS } from '../sim/body';
import type { Ports } from '../sim/design';
import type { Pt } from '../sim/geom';
import type { OrganKind, OrganSpec, Sport } from '../sim/types';

/** All positions in cm on a 180 cm athlete seen from the front. x = 0 is the midline, y grows downwards. */
export interface OrganPlace {
  id: string;
  kind: OrganKind;
  name: string;
  short: string;
  c: Pt;
  r: number;
  i: Pt;
  o: Pt;
}
/** Tapered capsule: ax, ay, ar, bx, by, br. The silhouette is the soft union of all of them. */
export type Bone = [number, number, number, number, number, number];
export interface Anatomy {
  organs: Record<string, OrganPlace>;
  bones: Bone[];
  /** Pivot and tip of each arm, for the pose and the subtle movement in a run. */
  shoulderL: Pt;
  shoulderR: Pt;
}

export const AORTA: Pt = [6.5, 57];
export const CAVA: Pt = [-6.5, 57];
export const HEART: Pt = [0, 46];

const TRUNK: Bone[] = [
  [0, 9.5, 8.2, 0, 16.5, 6.4],
  [0, 22, 4.8, 0, 31, 5.6],
  [-15, 35.5, 5, 0, 28.5, 5.4],
  [15, 35.5, 5, 0, 28.5, 5.4],
  [-7.5, 43.5, 10.5, -6, 60, 9.5],
  [7.5, 43.5, 10.5, 6, 60, 9.5],
  [-4.5, 62, 10, -4, 80, 8.8],
  [4.5, 62, 10, 4, 80, 8.8],
  [-6.5, 91, 10.4, 6.5, 91, 10.4],
];
const LEGS: Bone[] = [-1, 1].flatMap((s): Bone[] => [
  [s * 9.5, 97, 10, s * 11.8, 128, 6.9],
  [s * 12, 124, 6.6, s * 12.4, 136, 5.8],
  [s * 12.8, 138, 5.8, s * 14, 147, 6.7],
  [s * 14, 147, 6.7, s * 13.6, 167, 3.5],
  [s * 13.8, 170, 3.8, s * 17.5, 177, 2.9],
]);
/** Arm from a shoulder via elbow to hand. */
const arm = (sh: Pt, el: Pt, wr: Pt, hand: Pt): Bone[] => [
  [sh[0], sh[1], 6.8, sh[0] + (el[0] - sh[0]) * 0.25, sh[1] + (el[1] - sh[1]) * 0.25, 6.2],
  [sh[0] + (el[0] - sh[0]) * 0.2, sh[1] + (el[1] - sh[1]) * 0.2, 6, el[0], el[1], 4.4],
  [el[0], el[1], 4.6, wr[0], wr[1], 2.9],
  [wr[0], wr[1], 3, hand[0], hand[1], 2.6],
];

type ArmPose = { l: [Pt, Pt, Pt, Pt]; r: [Pt, Pt, Pt, Pt]; extra?: Bone[] };
const flip = (p: Pt): Pt => [-p[0], p[1]];
const both = (sh: Pt, el: Pt, wr: Pt, hand: Pt): ArmPose => ({ r: [sh, el, wr, hand], l: [flip(sh), flip(el), flip(wr), flip(hand)] });

const POSES: Record<Sport, ArmPose> = {
  walk: both([18.5, 38], [27, 64], [33, 86], [35.5, 94]),
  run: both([18.5, 38], [29.5, 62], [29, 82], [27.5, 88]),
  padel: {
    l: [[-18.5, 38], [-31, 60], [-37, 78], [-40, 84]],
    r: [[18.5, 37], [32, 55], [43, 40], [46, 34]],
    extra: [[47, 32, 1, 51, 24, 1], [54, 14, 6.4, 53, 17, 6]],
  },
  swim: both([17, 35], [28.5, 13], [23.5, -9], [21, -17]),
  hyrox: both([19, 38], [30, 60], [36, 80], [37.5, 88]),
};

const place = (id: string, kind: OrganKind, name: string, short: string, c: Pt, r: number, ai: number, ao: number): OrganPlace => {
  const at = (deg: number): Pt => {
    const a = (deg * Math.PI) / 180;
    return [Math.round((c[0] + Math.cos(a) * r) * 10) / 10, Math.round((c[1] + Math.sin(a) * r) * 10) / 10];
  };
  return { id, kind, name, short, c, r, i: at(ai), o: at(ao) };
};

/** Left and right are as you see them on the screen, like a mirror. */
function organsFor(sport: Sport): Record<string, OrganPlace> {
  const p = POSES[sport];
  const mid = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const armR = mid(p.r[0], p.r[1], sport === 'swim' ? 0.85 : 0.72);
  const armL = mid(p.l[0], p.l[1], sport === 'swim' ? 0.85 : 0.72);
  const up = sport === 'swim';
  const list = [
    place('brain', 'brain', 'the brain', 'Brain', [0, 12], 7.2, 38, 142),
    place('cor', 'cor', 'the heart muscle', 'Heart', HEART, 9.8, 0, 180),
    place('liver', 'liver', 'the liver', 'Liver', [-10.5, 72], 6, 25, 215),
    place('torso', 'torso', 'the torso', 'Torso', [11.5, 70], 6, 215, 20),
    place('gut', 'gut', 'the gut', 'Gut', [6.5, 86], 6.2, 215, 35),
    place('armL', 'arm', 'the left arm', 'Left arm', armL, 6.4, up ? 70 : -35, up ? 235 : 140),
    place('armR', 'arm', 'the right arm', 'Right arm', armR, 6.4, up ? 110 : 215, up ? -55 : 40),
    place('legL', 'leg', 'the left leg', 'Left leg', [-11, 118], 8, -50, 170),
    place('legR', 'leg', 'the right leg', 'Right leg', [11, 118], 8, -130, 10),
    place('skinL', 'skin', 'the skin on the left', 'Left skin', [-18, 97], 6, 100, -100),
    place('skinR', 'skin', 'the skin on the right', 'Right skin', [18, 97], 6, 80, -80),
    place('calfL', 'skin', 'the skin of the left calf', 'Left calf', [-14, 151], 6, -60, 180),
    place('calfR', 'skin', 'the skin of the right calf', 'Right calf', [14, 151], 6, -120, 0),
  ];
  return Object.fromEntries(list.map((o) => [o.id, o]));
}

const cache = new Map<Sport, Anatomy>();
export function anatomy(sport: Sport): Anatomy {
  let a = cache.get(sport);
  if (!a) {
    const p = POSES[sport];
    a = {
      organs: organsFor(sport),
      bones: [...TRUNK, ...LEGS, ...arm(...p.l), ...arm(...p.r), ...(p.extra ?? [])],
      shoulderL: p.l[0],
      shoulderR: p.r[0],
    };
    cache.set(sport, a);
  }
  return a;
}

export function portsFor(sport: Sport, organs: readonly string[]): Ports {
  const an = anatomy(sport);
  const out: Ports = { A: AORTA, V: CAVA };
  for (const id of organs) {
    out[id + '.i'] = an.organs[id]!.i;
    out[id + '.o'] = an.organs[id]!.o;
  }
  return out;
}

export function organSpecs(ids: readonly string[], sport: Sport = 'run'): OrganSpec[] {
  const an = anatomy(sport);
  return ids.map((id) => ({ id, ...ORGANS[an.organs[id]!.kind] }));
}
