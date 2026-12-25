import { describe, expect, it } from 'vitest';
import { BODY, ORGANS } from '../src/sim/body';
import { Net } from '../src/sim/net';
import { steady } from '../src/sim/steady';
import { TUNED } from './fixture';
import type { OrganSpec, VesselSpec } from '../src/sim/types';

const EDGES: [string, string, number][] = [
  ['A', 'cor', 8], ['cor', 'heart.i', 6], ['A', 'n1', 25], ['n1', 'brain.i', 35], ['cor', 'n2', 35],
  ['n2', 'gut.i', 12], ['n2', 'n3', 20], ['n3', 'legL.i', 45], ['n3', 'legR.i', 45], ['heart.o', 'V', 10],
  ['brain.o', 'V', 50], ['gut.o', 'm2', 12], ['m2', 'V', 35], ['legL.o', 'm3', 45], ['legR.o', 'm3', 45],
  ['m3', 'skin.i', 20], ['skin.o', 'm2', 20], ['m3', 'm2', 20],
];
const organs: OrganSpec[] = [
  { id: 'heart', ...ORGANS.cor }, { id: 'brain', ...ORGANS.brain }, { id: 'gut', ...ORGANS.gut },
  { id: 'legL', ...ORGANS.leg }, { id: 'legR', ...ORGANS.leg },
  { id: 'skin', ...ORGANS.skin, gmax: 0.3, bedVolume: 0.12 },
];

function run(sizes: number[], gut = 0.4) {
  const vessels: VesselSpec[] = EDGES.map(([from, to, length], i) => ({ id: 'e' + i, from, to, length, size: sizes[i]! }));
  const net = new Net(vessels, organs, BODY);
  const s = steady(net, {
    hr: 180, act: [0, 0, 0, 1, 1, 0], valve: [1, 1, gut, 1, 1, 1], core: 38, lac: 1, o2: 0.2, fuel: 1, skinTemp: 32,
  });
  return { q: s.q, pa: s.pa, leg: s.organs[3]!.flow, met: s.organs[3]!.sat * 100 };
}
const near = (x: number, want: number, tol = 0.05): void => {
  expect(Math.abs(x - want), `${x.toFixed(3)} vs ${want}`).toBeLessThanOrEqual(Math.max(Math.abs(want) * tol, 0.006));
};
const uniform = (s: number): number[] => EDGES.map(() => s);

describe('golden steady states (HR 180)', () => {
  const rows: [string, number[], number, number, number, number][] = [
    ['all 3', uniform(3), 6.9, 173, 1.72, 25],
    ['all 5', uniform(5), 11.8, 131, 4.37, 65],
    ['all 6', uniform(6), 13.2, 101, 5.38, 79],
    ['all 7', uniform(7), 7.9, 45, 3.38, 50],
    ['tuned', TUNED, 14.2, 105, 6.07, 90],
  ];
  for (const [name, sizes, q, pa, leg, met] of rows)
    it(name, () => {
      const r = run(sizes);
      near(r.q, q);
      near(r.pa, pa);
      near(r.leg, leg);
      near(r.met, met);
    });
  it('all 8 collapses', () => {
    const r = run(uniform(8));
    expect(r.q).toBe(0);
    expect(r.pa).toBe(0);
  });
  it('one narrow trunk starves the legs', () => {
    const s = TUNED.slice();
    s[4] = 3;
    near(run(s).met, 58);
  });
  it('an open gut steals from the legs', () => near(run(TUNED, 1).met, 83));
});
