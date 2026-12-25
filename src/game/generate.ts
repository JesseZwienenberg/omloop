import { autoLayout } from '../content/layouts';
import type { Level } from '../content/levels';
import { taskOf } from '../content/task';
import { ADAPTATIONS } from '../content/training';
import { cloneDesign, type Design } from '../sim/design';
import { evaluate } from '../sim/evaluate';
import { climb } from '../sim/optimizer';
import { hashSeed, Rng } from '../sim/rng';
import type { Body, Intensity, Phase, Rule, Sport } from '../sim/types';
import type { Targets } from './medals';

export interface Twist {
  id: string;
  name: string;
  line: string;
  body?: (b: Partial<Body>) => void;
  phases?: (p: Phase[], r: Rng) => void;
  meal?: number;
}
/** Surprises for Endless and the daily challenge. Every one of them only changes level data. */
export const TWISTS: Twist[] = [
  { id: 'heatwave', name: 'Heatwave', line: 'The air is almost as warm as the skin.', body: (b) => { b.skinTemp = 34.6; b.startTemp = 37.5; } },
  { id: 'dry', name: 'Dehydration', line: 'A quarter litre of blood is gone.', body: (b) => { b.fixed = (b.fixed ?? 2.6) + 0.25; } },
  { id: 'altitude', name: 'Altitude', line: 'Every litre of blood carries 14% less oxygen.', body: (b) => { b.o2 = 0.172; } },
  { id: 'meal', name: 'Big meal', line: 'The gut is wide open and hungry.', meal: 2.4, phases: (p) => p.forEach((x) => (x.need = { ...x.need, gut: 7 })) },
  { id: 'cramp', name: 'Tight muscles', line: 'Muscles squeeze their own vessels.', body: (b) => { b.bedConductance = 0.74; } },
  { id: 'heavy', name: 'Heavy legs', line: 'You start with legs full of lactate.', body: (b) => { b.startLactate = 6; b.startLegLactate = 14; } },
  { id: 'sluggish', name: 'Sluggish heart', line: 'The heart takes twice as long to speed up.', body: (b) => { b.hrTau = 11; } },
];

const gutReflex: Rule = { sensor: 'oxygen', organ: 'leg', cmp: 'below', value: 80, act: { kind: 'valve', group: 'gut', to: 0.1 }, until: 90 };

// ------------------------------------------------------------------ endless

export const ENDLESS_ORGANS = ['brain', 'cor', 'gut', 'armL', 'armR', 'legL', 'legR', 'skinL', 'skinR'];
export const FIRST_BUDGET = 620;
export const BUDGET_STEP = 35;

const SHAPES: { name: string; int: Intensity; weight?: Intensity }[] = [
  { name: 'Run', int: { legs: 1.05 } }, { name: 'Hill', int: { legs: 1.3 } }, { name: 'Row', int: { legs: 0.8, arms: 0.75 } },
  { name: 'Climb rope', int: { legs: 0.35, arms: 1.35 } }, { name: 'Carry', int: { legs: 0.8, arms: 0.9 } }, { name: 'Jumps', int: { legs: 1.2, arms: 0.4 } },
];

/** One wave: two or three efforts that grow with every wave, plus a surprise from wave 2 on. */
export function wave(seed: number, n: number): { level: Level; twist: Twist | null } {
  const r = new Rng(seed * 7919 + n * 104729);
  const grow = 0.92 + 0.045 * (n - 1);
  const body: Partial<Body> = { fixed: 2.7 };
  const picks = r.shuffle(SHAPES).slice(0, n < 3 ? 2 : 3);
  const scale = (i: Intensity): Intensity => Object.fromEntries(Object.entries(i).map(([k, v]) => [k, Math.round(v * grow * 100) / 100]));
  const phases: Phase[] = picks.map((s, i) => ({ id: 'w' + i, name: s.name, work: Math.round(r.range(230, 330)), int: scale(s.int), ramp: 2 }));
  const twist = n > 1 ? r.pick(TWISTS) : null;
  twist?.body?.(body);
  twist?.phases?.(phases, r);
  const work = phases.reduce((a, p) => a + p.work, 0);
  return {
    twist,
    level: {
      id: 'endless', n: 99, chapter: -1, name: `Wave ${n}`, isEvent: true, sport: 'hyrox', organs: ENDLESS_ORGANS, body, meal: twist?.meal ?? 1,
      ev: { timeScale: 16, phases }, intro: '', learned: '', hint: 'Look at the phase with the lowest numbers first.',
      goals: twist?.id === 'meal' ? [{ organ: 'gut', min: 0.4, text: 'Keep the gut 40% supplied on average' }] : [],
      valves: ['legs', 'arms', 'gut', 'skin'], slots: 3, limit: Math.round(work / 0.58), points: 0,
    },
  };
}
/** A ready-made body to begin with, tuned to fit the first budget. */
export function starter(): Design {
  const d = autoLayout(ENDLESS_ORGANS, 'hyrox', true, 5).design;
  for (const v of d.vessels) {
    const s = v.a + v.b;
    v.size = /brain/.test(s) ? 1 : /cor|gut/.test(s) ? 2 : /arm/.test(s) ? 3 : /skin/.test(s) ? 4 : /^A|V$/.test(s) ? 7 : /leg/.test(s) ? 6 : 5;
  }
  d.plan = Object.fromEntries(['w0', 'w1', 'w2'].map((w) => [w, { gut: 0.2 }]));
  return d;
}
export const offer = (seed: number, n: number): string[] => new Rng(seed * 31 + n * 17).shuffle(ADAPTATIONS).slice(0, 3).map((a) => a.id);

// ------------------------------------------------------------------ daily

export interface Daily {
  date: string;
  level: Level;
  twist: Twist;
  targets: Targets;
  /** Best design the bot found, as proof. */
  proof: Design;
}
const BODIES: { name: string; body: Partial<Body> }[] = [
  { name: 'Big heart', body: { stroke: 0.15, heartO2: 1.2 } }, { name: 'Small body', body: { fixed: 2.8 } }, { name: 'Quick heart', body: { hrTau: 3, hrMax: 178 } },
  { name: 'Dense muscles', body: { extraction: 0.03, bedVolume: 1.15 } }, { name: 'Long vessels', body: { wallConductance: 0.88 } }, { name: 'Thin walls', body: { wallVolume: 1.1 } },
];
const DAYS: { name: string; sport: Sport; organs: string[]; ts: number; phases: (r: Rng) => Phase[] }[] = [
  { name: 'Tempo run', sport: 'run', organs: ['brain', 'cor', 'gut', 'legL', 'legR', 'skinL', 'skinR'], ts: 18, phases: (r) => [ph('a', 'Settle in', 250, { legs: 0.95 }), ph('b', 'Tempo', 520, { legs: r.range(1.15, 1.3) }), ph('c', 'Finish', 150, { legs: 1.45 })] },
  { name: 'Hill repeats', sport: 'run', organs: ['brain', 'cor', 'liver', 'legL', 'legR', 'skinL', 'skinR'], ts: 14, phases: (r) => [1, 2, 3].flatMap((i) => [ph('up', `Uphill ${i}`, 150, { legs: r.range(1.35, 1.5) }), { ...ph('down', `Downhill ${i}`, 90, { legs: 0.4 }), timed: true }]) },
  { name: 'Open water', sport: 'swim', organs: ['brain', 'cor', 'armL', 'armR', 'legL', 'legR', 'skinL', 'skinR'], ts: 18, phases: (r) => [ph('a', 'Out', 380, { arms: 1.3, legs: 0.4 }), ph('b', 'Against the current', 320, { arms: r.range(1.5, 1.7), legs: 0.6 }), ph('c', 'Home', 250, { arms: 1.4, legs: 0.7 })] },
  { name: 'Padel evening', sport: 'padel', organs: ['brain', 'cor', 'gut', 'legL', 'legR', 'skinL', 'skinR'], ts: 11, phases: (r) => [{ ...ph('match', 'Match', 0, {}), random: { count: 6, work: 480, rest: 380, spread: 0.7, hard: { legs: r.range(1.3, 1.45) }, easy: { legs: 0.15 } } }] },
  { name: 'Station circuit', sport: 'hyrox', organs: ['brain', 'cor', 'torso', 'armL', 'armR', 'legL', 'legR'], ts: 13, phases: (r) => [ph('run', 'Run 1', 190, { legs: 1.05 }), ph('row', 'Row', 180, { legs: 0.9, arms: r.range(0.8, 1), torso: 0.8 }), ph('run', 'Run 2', 190, { legs: 1.05 }), ph('sled', 'Sled push', 100, { legs: 1.5, torso: 0.9 })] },
];
function ph(id: string, name: string, work: number, int: Intensity): Phase {
  return { id, name, work, int: Object.fromEntries(Object.entries(int).map(([k, v]) => [k, Math.round(v * 100) / 100])), ramp: 2 };
}

/**
 * Today's body, event and twist, all from the date. The same bot that balances the campaign then
 * plays it. If it cannot finish, the event is made a little easier and tried again.
 */
export function daily(date: string): Daily {
  const r = new Rng(hashSeed('omloop ' + date));
  const day = r.pick(DAYS);
  const shape = r.pick(BODIES);
  const allowed = TWISTS.filter((t) => (t.id !== 'meal' || day.organs.includes('gut')) && (t.id !== 'heatwave' || day.organs.includes('skinL')) && !(t.id === 'heatwave' && day.sport === 'swim'));
  const twist = r.pick(allowed);
  const seed = r.int(1, 1e6);
  for (let ease = 1; ; ease *= 0.92) {
    const body: Partial<Body> = { fixed: 2.8, ...shape.body };
    if (day.sport === 'swim') Object.assign(body, { pvHalf: 3, skinTemp: 27 });
    twist.body?.(body);
    const phases = structuredClone(day.phases(new Rng(seed)));
    twist.phases?.(phases, r);
    for (const p of phases) {
      const soft = (i: Intensity): void => { for (const k of Object.keys(i) as (keyof Intensity)[]) i[k] = Math.round(i[k]! * ease * 100) / 100; };
      soft(p.int);
      if (p.random) soft(p.random.hard);
    }
    const random = phases.some((p) => p.random);
    const level: Level = {
      id: 'daily-' + date, n: 50, chapter: -1, name: day.name, isEvent: true, sport: day.sport, organs: day.organs, body, meal: twist.meal ?? 1,
      ev: { timeScale: day.ts, phases }, intro: `${shape.name}. ${twist.name}: ${twist.line.charAt(0).toLowerCase()}${twist.line.slice(1)}`, learned: '', hint: 'Look at the phase with the lowest numbers first.',
      goals: twist.id === 'meal' ? [{ organ: 'gut', min: 0.45, text: 'Keep the gut 45% supplied on average' }] : [],
      valves: (['legs', 'arms', 'torso', 'gut', 'liver', 'skin'] as const).filter((g) => day.organs.some((o) => o.startsWith(g === 'legs' ? 'leg' : g === 'arms' ? 'arm' : g))),
      slots: random ? 3 : 2, limit: 1e6, points: 0,
    };
    const task = taskOf(level);
    const start = autoLayout(day.organs, day.sport, day.sport !== 'swim', 5);
    if (day.organs.includes('gut')) start.design.rules = [structuredClone(gutReflex)];
    const seeds = random ? [1, 2] : [1];
    const fast = climb(task, start.design, { aim: 'time', seeds, ties: start.ties, maxEvals: 260 });
    const runs = seeds.map((s) => evaluate(task, fast.design, s));
    if (!runs.every((x) => x.completed) && ease > 0.4) continue;
    const best = Math.max(...runs.map((x) => x.time));
    level.limit = Math.round(best * 1.45);
    task.limit = level.limit;
    const small = climb(task, cloneDesign(fast.design), { aim: 'vol', seeds, ties: start.ties, maxEvals: 160 });
    const thrift = climb(task, cloneDesign(fast.design), { aim: 'energy', seeds, ties: start.ties, maxEvals: 160 });
    // the coarse search can end just past the edge; fall back to the proven design then
    const judge = (d: Design): { energy: number; vol: number } => {
      const rs = seeds.map((s) => evaluate(task, d, s));
      const ok = rs.every((x) => x.completed) ? rs : runs;
      return { energy: Math.max(...ok.map((x) => x.energy)), vol: ok[0]!.vol };
    };
    const v = judge(small.design);
    const e = judge(thrift.design);
    const steps = (b: number, ref: number, dp: number): number[] => [ref, b + (ref - b) * 0.5, b + (ref - b) * 0.22, b * 1.015].map((x) => Math.ceil(x * dp) / dp);
    return {
      date, level, twist, proof: fast.design,
      targets: { time: steps(best, level.limit, 1), energy: steps(e.energy, Math.max(runs[0]!.energy, v.energy) * 1.05, 100), vol: steps(v.vol, runs[0]!.vol, 1) },
    };
  }
}
export const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
