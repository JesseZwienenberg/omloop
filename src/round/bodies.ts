import type { Pt } from '../sim/geom';

/** The body is the map: where blood starts, which places can wake up, and what a day in it looks like. */
export interface Site { id: string; name: string; p: Pt; group: string; sweet: number }
export interface Happening { name: string; text: string; groups: string[] }
export interface Body {
  hearts: Pt[];
  stomach: Pt;
  first: string[];
  sites: Site[];
  days: Happening[];
  /** Vessel at the start and every morning, in cm. */
  stock: number;
  more: number;
  view: [number, number, number, number];
}
const both = (f: (s: 1 | -1, side: string) => Site[]): Site[] => [...f(-1, 'Left '), ...f(1, 'Right ')];

export const HUMAN: Body = {
  stock: 215, more: 40, hearts: [[0, 46]], stomach: [11, 66], view: [-41, 0, 82, 180],
  first: ['thigh1', 'brain'],
  sites: [
    { id: 'brain', name: 'Brain', p: [0, 10], group: 'head', sweet: 0.5 },
    { id: 'liver', name: 'Liver', p: [-9, 66], group: 'belly', sweet: 0 },
    { id: 'gut', name: 'Gut', p: [0, 92], group: 'belly', sweet: 0 },
    ...both((s, n) => [
      { id: 'shoulder' + s, name: n + 'shoulder', p: [s * 17, 37], group: 'arms', sweet: 0 },
      { id: 'elbow' + s, name: n + 'elbow', p: [s * 25, 60], group: 'arms', sweet: 0.3 },
      { id: 'hand' + s, name: n + 'hand', p: [s * 35, 89], group: 'arms', sweet: 0 },
      { id: 'thigh' + s, name: n + 'thigh', p: [s * 12, 114], group: 'legs', sweet: 0.35 },
      { id: 'knee' + s, name: n + 'knee', p: [s * 12.5, 134], group: 'legs', sweet: 0 },
      { id: 'calf' + s, name: n + 'calf', p: [s * 14.5, 152], group: 'legs', sweet: 0.35 },
      { id: 'foot' + s, name: n + 'foot', p: [s * 15.5, 173], group: 'legs', sweet: 0 },
    ]),
  ],
  days: [
    { name: 'A quiet day', text: 'Just waking up.', groups: [] },
    { name: 'A long walk', text: 'The legs use twice as much.', groups: ['legs'] },
    { name: 'A big lunch', text: 'The belly uses twice as much.', groups: ['belly'] },
    { name: 'An exam', text: 'The brain uses three times as much.', groups: ['head', 'head'] },
    { name: 'Moving house', text: 'The arms use twice as much.', groups: ['arms'] },
    { name: 'A run', text: 'The legs use three times as much.', groups: ['legs', 'legs'] },
    { name: 'A dance night', text: 'Arms and legs use twice as much.', groups: ['arms', 'legs'] },
  ],
};
