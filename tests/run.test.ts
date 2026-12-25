import { describe, expect, it } from 'vitest';
import { BODY, ORGANS } from '../src/sim/body';
import { Net } from '../src/sim/net';
import { Rng } from '../src/sim/rng';
import { Run } from '../src/sim/run';
import { condFor, steady } from '../src/sim/steady';
import type { EventSpec, OrganSpec, VesselSpec } from '../src/sim/types';
import { TUNED } from './fixture';

const E: [string, string, number][] = [
  ['A', 'c', 8], ['c', 'cor.i', 6], ['A', 'n1', 25], ['n1', 'brain.i', 35], ['c', 'n2', 35], ['n2', 'gut.i', 12],
  ['n2', 'n3', 20], ['n3', 'legL.i', 45], ['n3', 'legR.i', 45], ['cor.o', 'V', 10], ['brain.o', 'V', 50],
  ['gut.o', 'm2', 12], ['m2', 'V', 35], ['legL.o', 'm3', 45], ['legR.o', 'm3', 45], ['m3', 'skin.i', 20],
  ['skin.o', 'm2', 20], ['m3', 'm2', 20],
];
const organs: OrganSpec[] = (['cor', 'brain', 'gut'] as const).map((k): OrganSpec => ({ id: k, ...ORGANS[k] })).concat([
  { id: 'legL', ...ORGANS.leg }, { id: 'legR', ...ORGANS.leg }, { id: 'skin', ...ORGANS.skin, gmax: 0.3, bedVolume: 0.12 },
]);
const make = (sizes = TUNED): Net =>
  new Net(E.map(([from, to, length], i): VesselSpec => ({ id: 'e' + i, from, to, length, size: sizes[i]! })), organs, BODY);
const run5k: EventSpec = {
  timeScale: 20,
  phases: [
    { id: 'w', name: 'Warm-up', work: 200, timed: true, int: { legs: 0.4 } },
    { id: 'r', name: 'Run', work: 1200, int: { legs: 1 } },
  ],
};
const match: EventSpec = {
  timeScale: 8,
  phases: [{ id: 'm', name: 'Match', work: 0, int: {}, random: { count: 8, work: 200, rest: 200, spread: 0.8, hard: { legs: 1.1 }, easy: { legs: 0.2 } } }],
};

const EASY_GUT = Object.fromEntries(['w', 'r', 'm', 'g'].map((k) => [k, { gut: 0.4 }]));

describe('dynamic run', () => {
  it('conserves blood in every tick, also when valves jump', () => {
    const r = new Run(make(), run5k, { plan: EASY_GUT, rules: [], seed: 1 });
    const rng = new Rng(7);
    for (let i = 0; i < 6000 && !r.done; i++) {
      if (i % 40 === 0) for (let k = 0; k < r.valve.length; k++) r.valve[k] = rng.next();
      r.step();
      const sum = r.va + r.vv + r.bedVol + r.net.vesselVolume + BODY.fixed;
      expect(Math.abs(sum - 5)).toBeLessThan(1e-9);
      expect(r.va).toBeGreaterThanOrEqual(0);
      expect(r.vv).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(r.pa) && r.pa < 260).toBe(true);
    }
  });

  it('settles on the steady solution', () => {
    const net = make();
    const ev: EventSpec = { timeScale: 0.001, phases: [{ id: 'r', name: 'Run', work: 1e9, int: { legs: 1 } }] };
    const r = new Run(net, ev, { plan: EASY_GUT, rules: [], seed: 1 });
    for (let i = 0; i < 3000; i++) r.step();
    const s = steady(make(), condFor(net, { legs: 1 }, { gut: 0.4 }));
    expect(Math.abs(r.pa - s.pa)).toBeLessThan(0.5);
    expect(Math.abs(r.q - s.q)).toBeLessThan(0.05);
    expect(Math.abs(r.sat[3]! - s.organs[3]!.sat)).toBeLessThan(0.01);
  });

  it('is identical for identical seeds and differs for others', () => {
    const go = (seed: number): string => {
      const r = new Run(make(), match, { plan: EASY_GUT, rules: [], seed }).finish();
      return [r.t, r.core, r.lac, r.energy, r.pa].join();
    };
    expect(go(5)).toBe(go(5));
    expect(go(5)).not.toBe(go(6));
  });

  it('opening big muscles suddenly makes the pressure dip', () => {
    const r = new Run(make(), { timeScale: 1, phases: [{ id: 'g', name: 'Go', work: 60, int: { legs: 1 }, ramp: 0.3 }] }, { plan: EASY_GUT, rules: [], seed: 1 });
    const p0 = r.pa;
    let low = 999;
    for (let i = 0; i < 900; i++) {
      r.step();
      low = Math.min(low, r.pa);
    }
    expect(low).toBeLessThan(p0 - 25);
    expect(r.pa).toBeGreaterThan(low + 20);
  });

  it('too wide a network faints, a rule without an until value flutters', () => {
    const wide = new Run(make(TUNED.map(() => 8)), run5k, { plan: {}, rules: [], seed: 1 }).finish();
    expect(wide.fail).toBe('pressure');
    const flips = (until: number | null): number =>
      new Run(make(), match, {
        plan: {}, seed: 3,
        rules: [{ sensor: 'pressure', cmp: 'below', value: 104, act: { kind: 'valve', group: 'gut', to: 0.1 }, until }],
      }).finish().log.filter((l) => l.kind === 'rule-on').length;
    expect(flips(null)).toBeGreaterThan(flips(125));
  });
});
