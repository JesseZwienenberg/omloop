import type { Pt } from '../sim/geom';
import type { Bone } from '../content/anatomy';

/** A body is a map: where blood starts, which places can wake up, and what a day in it looks like. */
export interface Site { id: string; name: string; p: Pt; group: string; sweet: number }
export interface Happening { name: string; text: string; groups: string[] }
export interface Body {
  id: 'human' | 'octopus';
  name: string;
  hearts: Pt[];
  stomach: Pt;
  first: string[];
  sites: Site[];
  days: Happening[];
  /** Vessel at the start and every morning, in cm. */
  stock: number;
  more: number;
  bones: Bone[] | null;
  view: [number, number, number, number];
}
const both = (f: (s: 1 | -1, side: string) => Site[]): Site[] => [...f(-1, 'Left '), ...f(1, 'Right ')];

export const HUMAN: Body = {
  id: 'human', name: 'Human', stock: 190, more: 62, hearts: [[0, 46]], stomach: [13, 65], bones: null, view: [-41, 0, 82, 180],
  first: ['thigh1', 'brain'],
  sites: [
    { id: 'brain', name: 'Brain', p: [0, 10], group: 'head', sweet: 0.5 },
    { id: 'liver', name: 'Liver', p: [-9, 66], group: 'belly', sweet: 0.2 },
    { id: 'gut', name: 'Gut', p: [0, 92], group: 'belly', sweet: 0.1 },
    ...both((s, n) => [
      { id: 'shoulder' + s, name: n + 'shoulder', p: [s * 17, 37], group: 'arms', sweet: 0.15 },
      { id: 'elbow' + s, name: n + 'elbow', p: [s * 25, 60], group: 'arms', sweet: 0.2 },
      { id: 'hand' + s, name: n + 'hand', p: [s * 35, 89], group: 'arms', sweet: 0.15 },
      { id: 'thigh' + s, name: n + 'thigh', p: [s * 12, 114], group: 'legs', sweet: 0.3 },
      { id: 'knee' + s, name: n + 'knee', p: [s * 12.5, 134], group: 'legs', sweet: 0.15 },
      { id: 'calf' + s, name: n + 'calf', p: [s * 14.5, 152], group: 'legs', sweet: 0.3 },
      { id: 'foot' + s, name: n + 'foot', p: [s * 15.5, 173], group: 'legs', sweet: 0.1 },
    ]),
  ],
  days: [
    { name: 'A quiet day', text: 'Just waking up.', groups: [] },
    { name: 'A long walk', text: 'The legs want more.', groups: ['legs'] },
    { name: 'A big lunch', text: 'The belly wants more.', groups: ['belly'] },
    { name: 'An exam', text: 'The head wants a lot more.', groups: ['head', 'head'] },
    { name: 'Moving house', text: 'The arms want more.', groups: ['arms'] },
    { name: 'A run', text: 'The legs want a lot more.', groups: ['legs', 'legs'] },
    { name: 'A dance night', text: 'Arms and legs want more.', groups: ['arms', 'legs'] },
  ],
};

const armBones = (s: 1 | -1): Bone[] => {
  const arms: Pt[][] = [
    [[13, 77], [34, 72], [50, 58], [52, 40]], [[13, 84], [36, 94], [53, 106], [50, 122]],
    [[9, 90], [26, 114], [38, 138], [33, 158]], [[4, 92], [10, 124], [16, 150], [9, 172]],
  ];
  const r = [8, 6, 4.4, 2.8];
  return arms.flatMap((a) => [0, 1, 2].map((i): Bone => [s * a[i]![0], a[i]![1], r[i]!, s * a[i + 1]![0], a[i + 1]![1], r[i + 1]!]));
};
export const OCTOPUS: Body = {
  id: 'octopus', name: 'Octopus', stock: 230, more: 78, hearts: [[0, 46], [-14, 40], [14, 40]], stomach: [0, 23], view: [-57, 2, 114, 178],
  bones: [[0, 28, 23, 0, 46, 22], [0, 58, 17, 0, 76, 17], ...armBones(1), ...armBones(-1)],
  first: ['a1in1', 'brain'],
  sites: [
    { id: 'brain', name: 'Brain', p: [0, 70], group: 'head', sweet: 0.5 },
    ...both((s, n) => [
      { id: 'eye' + s, name: n + 'eye', p: [s * 12, 61], group: 'head', sweet: 0.3 },
      ...([[[32, 72], [52, 44]], [[36, 94], [51, 118]], [[25, 113], [35, 153]], [[9.5, 122], [11, 166]]] as Pt[][]).flatMap(([a, b], i): Site[] => [
        { id: `a${i + 1}in${s}`, name: `${n}arm ${i + 1}`, p: [s * a![0], a![1]], group: i < 2 ? 'front' : 'back', sweet: 0.3 },
        { id: `a${i + 1}tip${s}`, name: `${n}tip ${i + 1}`, p: [s * b![0], b![1]], group: i < 2 ? 'front' : 'back', sweet: 0.15 },
      ]),
    ]),
  ],
  days: [
    { name: 'A quiet day', text: 'Floating in the reef.', groups: [] },
    { name: 'Chasing a crab', text: 'The back arms want more.', groups: ['back'] },
    { name: 'Opening a jar', text: 'The front arms want more.', groups: ['front'] },
    { name: 'Changing colour', text: 'Head and eyes want a lot more.', groups: ['head', 'head'] },
    { name: 'Juggling shells', text: 'All arms want more.', groups: ['front', 'back'] },
    { name: 'Escaping a shark', text: 'The back arms want a lot more.', groups: ['back', 'back'] },
    { name: 'Building a den', text: 'The front arms want a lot more.', groups: ['front', 'front'] },
  ],
};
export const BODIES = { human: HUMAN, octopus: OCTOPUS };
