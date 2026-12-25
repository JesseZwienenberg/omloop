import type { Pt } from '../sim/geom';

/**
 * The map of the big body. A zone is something you can look into: the whole body, a part such as a leg, or
 * an organ that has been opened. Every place inside an opened zone needs blood, and can be opened in turn.
 * Ids spell out the way down: `legR`, `legR.0` (its thigh), `legR.0.3` (the fourth bundle in there).
 */
export type Kind = 'muscle' | 'brain' | 'gut' | 'liver';
export interface Place {
  id: string;
  name: string;
  kind: Kind;
  p: Pt;
  need: number;
}
export interface Zone {
  id: string;
  name: string;
  kind: Kind;
  /** 0 is the whole body, 1 a part of it, 2 and up the inside of an organ. */
  depth: number;
  c: Pt;
  /** Size of one place in here, in cm. Everything that is drawn or measured in a zone scales with it. */
  r: number;
  /** Where blood comes in. */
  gate: Pt;
  /** x, y, width and height that must be in view. */
  box: [number, number, number, number];
  places: Place[];
}
export const HEART: Pt = [0, 45.5];
/** Places at this depth cannot be opened any further. */
export const DEEPEST = 5;

type Part = { name: string; kind: Kind; gate: Pt; badge: Pt; r: number; box: Zone['box']; places: [string, number, number, number, Kind?][] };
const leg = (s: 1 | -1, name: string): Part => ({
  name, kind: 'muscle', gate: [s * 9, 99], badge: [s * 13, 131], r: 4.4, box: [s * 13.5 - 17, 92, 34, 87],
  places: [['Thigh', s * 15.4, 116, 3], ['Calf', s * 10.2, 141, 3], ['Foot', s * 15.6, 168, 1]],
});
const arm = (s: 1 | -1, name: string): Part => ({
  name, kind: 'muscle', gate: [s * 17.5, 36], badge: [s * 28.5, 67], r: 3.2, box: [s * 27 - 15.5, 30.5, 31, 69],
  places: [['Upper arm', s * 25.2, 50.5, 2], ['Forearm', s * 27.6, 72, 1], ['Hand', s * 35.4, 91, 1]],
});
/** The six parts, in the order in which they wake up. Left and right are as seen on the screen. */
export const PARTS: Record<string, Part> = {
  legR: leg(1, 'Right leg'),
  head: {
    name: 'Head', kind: 'brain', gate: [0, 28], badge: [0, 10.5], r: 1.75, box: [-11.5, 0, 23, 31],
    places: [['Left brain', -4.6, 8.4, 2], ['Right brain', 4.6, 8.4, 1], ['Eyes', 0, 16.4, 1]],
  },
  legL: leg(-1, 'Left leg'),
  belly: {
    name: 'Belly', kind: 'gut', gate: [0, 64], badge: [0, 82], r: 2.6, box: [-16, 60, 32, 40],
    places: [['Liver', -7.4, 74.5, 2, 'liver'], ['Stomach', 7.6, 76, 2], ['Gut', 0, 90, 2]],
  },
  armL: arm(-1, 'Left arm'),
  armR: arm(1, 'Right arm'),
};
export const PART_IDS = Object.keys(PARTS);

/** Where the places inside an organ lie, in units of its size. */
const SPREAD: Record<number, Pt[]> = {
  3: [[-0.5, -0.15], [0.48, 0.12], [-0.12, 0.8]],
  4: [[-0.52, -0.3], [0.52, -0.12], [-0.42, 0.62], [0.42, 0.82]],
  5: [[-0.55, -0.42], [0.55, -0.3], [0, 0.18], [-0.52, 0.72], [0.52, 0.84]],
};
const INSIDE: Record<Kind, [string, string, string]> = {
  muscle: ['Bundle', 'Fibre', 'Cell group'], brain: ['Area', 'Fold', 'Cell group'],
  gut: ['Loop', 'Fold', 'Cell group'], liver: ['Lobe', 'Lobule', 'Cell group'],
};
const COUNT = [0, 3, 4, 5];

export const depthOf = (id: string): number => (id === 'body' ? 0 : id.split('.').length);
export const parentOf = (id: string): string => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : 'body');
export const partOf = (id: string): string => id.split('.')[0]!;
/** The node where blood enters a zone. A part shares its gate with the body; deeper gates lie inside the organ. */
export const gateOf = (zone: string): string => (depthOf(zone) < 2 ? zone : zone + '^');

const cache = new Map<string, Zone>();
export function zone(id: string): Zone {
  let z = cache.get(id);
  if (z) return z;
  const depth = depthOf(id);
  if (depth === 0) z = { id, name: 'The whole body', kind: 'muscle', depth, c: [0, 90], r: 10, gate: HEART, box: [-41, -1, 82, 183], places: [] };
  else if (depth === 1) {
    const p = PARTS[id]!;
    z = { id, name: p.name, kind: p.kind, depth, c: p.badge, r: p.r, gate: p.gate, box: p.box, places: p.places.map(([name, x, y, need, kind], i) => ({ id: `${id}.${i}`, name, kind: kind ?? p.kind, p: [x, y], need })) };
  } else {
    const up = zone(parentOf(id));
    const at = up.places.find((p) => p.id === id)!;
    const R = up.r;
    const c = at.p;
    z = {
      id, name: at.name, kind: at.kind, depth, c, r: R * 0.23, gate: [c[0], c[1] - R * 1.12], box: [c[0] - R * 0.92, c[1] - R * 1.4, R * 1.84, R * 2.75],
      places: SPREAD[COUNT[at.need] ?? 3]!.map(([x, y], i) => ({ id: `${id}.${i}`, name: `${INSIDE[at.kind][Math.min(2, depth - 2)]} ${i + 1}`, kind: at.kind, p: [c[0] + x * R, c[1] + y * R], need: 1 })),
    };
  }
  cache.set(id, z);
  return z;
}
export function place(id: string): Place {
  return zone(parentOf(id)).places.find((p) => p.id === id)!;
}
