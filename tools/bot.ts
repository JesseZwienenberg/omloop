/**
 * The balancing bot. Plays every level without upgrades and proves the claims in BALANCE.md.
 *   npm run bot                 all levels, writes medals, solutions and BALANCE.md
 *   npm run bot -- rally sled   only these levels, prints but writes nothing
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LAYOUTS, layout } from '../src/content/layouts';
import { LEVELS, type Level } from '../src/content/levels';
import { taskOf } from '../src/content/task';
import { cloneDesign, type Design } from '../src/sim/design';
import { evaluate, type Result } from '../src/sim/evaluate';
import { climb, type Aim, type ClimbOptions } from '../src/sim/optimizer';
import { IGNORE, startFor } from './setup';

const AIMS: Aim[] = ['time', 'energy', 'vol'];
const TRAIN = [1, 2, 3, 4];
const FAIR = Array.from({ length: 20 }, (_, i) => 101 + i * 7);
const EVALS = 1400;

interface Best {
  layout: string;
  design: Design;
  time: number;
  energy: number;
  vol: number;
  completed: boolean;
}
interface Report {
  id: string;
  n: number;
  name: string;
  best: Record<Aim, Best>;
  uniform: Record<Aim, number>;
  ignore: { what: string; result: string; time: number; ok: boolean } | null;
  medals: Record<Aim, [number, number, number, number]>;
  fair: { ok: number; min: number; max: number } | null;
  checks: string[];
}

const mean = (rs: Result[], k: Aim): number => rs.reduce((a, r) => a + r[k], 0) / rs.length;

function play(l: Level): Report {
  const task = taskOf(l);
  const random = l.ev.phases.some((p) => p.random);
  // where chance plays a part, train with a small margin on the goals
  const drill = random ? { ...task, goals: task.goals.map((g) => ({ ...g, min: g.min + 0.02 })), limit: task.limit * 0.97 } : task;
  const seeds = random ? TRAIN : [1];
  const judge = (d: Design, name = ''): Best => {
    const rs = seeds.map((s) => evaluate(task, d, s));
    return { layout: name, design: d, time: mean(rs, 'time'), energy: mean(rs, 'energy'), vol: mean(rs, 'vol'), completed: rs.every((r) => r.completed) };
  };
  const better = (a: Best | null, b: Best, aim: Aim): Best => (!a || (b.completed && (!a.completed || b[aim] < a[aim])) ? b : a);
  const search = (start: { design: Design; ties: number[][] }, name: string, aim: Aim, opts: Partial<ClimbOptions> = {}): Best => {
    // a coarse time step finds the hill, the real one finishes the climb
    const a = climb(drill, start.design, { aim, seeds, ties: start.ties, maxEvals: EVALS, ...opts });
    const b = climb(drill, a.design, { aim, seeds, ties: start.ties, maxEvals: 120, dt: 1 / 30, ...opts });
    return judge(b.design, name);
  };

  const best: Partial<Record<Aim, Best>> = {};
  const uniform = { time: Infinity, energy: Infinity, vol: Infinity };
  const names = Object.keys(LAYOUTS[l.id]!);
  for (const name of names) {
    for (const size of [4, 5, 6, 7]) {
      const s = startFor(l.id, name);
      s.design.vessels.forEach((v) => (v.size = size));
      best.time = better(best.time ?? null, search(s, name, 'time', { seed: size }), 'time');
    }
    const flat = [best.time!.design, layout(LAYOUTS[l.id]![name]!, 5).design];
    for (let size = 1; size <= 9; size++)
      for (const base of flat) {
        const s = startFor(l.id, name).design;
        s.vessels.forEach((v) => (v.size = size));
        s.plan = structuredClone(base.plan);
        if (base.rules.length) s.rules = structuredClone(base.rules);
        const r = judge(s);
        if (r.completed) for (const a of AIMS) uniform[a] = Math.min(uniform[a], r[a]);
      }
  }
  for (const aim of ['energy', 'vol'] as const)
    for (const name of names) {
      const s = startFor(l.id, name);
      if (name === best.time!.layout) s.design = cloneDesign(best.time!.design);
      else s.design.vessels.forEach((v) => (v.size = aim === 'vol' ? 5 : 7));
      best[aim] = better(best[aim] ?? null, search(s, name, aim), aim);
      for (const other of AIMS) if (best[other]) best[aim] = better(best[aim]!, best[other]!, aim);
      const w = startFor(l.id, name);
      w.design.vessels.forEach((v) => (v.size = aim === 'vol' ? 4 : 8));
      w.design.plan = structuredClone(best.time!.design.plan);
      best[aim] = better(best[aim]!, search(w, name, aim, { seed: 9 }), aim);
    }

  const checks: string[] = [];
  if (!best.time!.completed) checks.push('not solvable');
  let ignore: Report['ignore'] = null;
  const ig = IGNORE[l.id];
  if (ig) {
    let b: Best | null = null;
    for (const size of ig.opts?.sizes === false ? [0] : [5, 6, 7]) {
      const x = ig.design(l);
      if (size) x.design.vessels.forEach((v) => (v.size = size));
      b = better(b, search(x, '', 'time', { ...ig.opts, seed: size + 1 }), 'time');
    }
    const loss = b!.time / best.time!.time - 1;
    ignore = {
      what: ig.what, time: b!.time, ok: !b!.completed || loss >= 0.02,
      result: b!.completed ? `${(loss * 100).toFixed(1)}% slower` : 'fails',
    };
    if (!ignore.ok) checks.push('lesson can be ignored');
  }

  // Medals: elite is what the bot achieves plus 1–2%, gold always beats the best uniform network.
  const medals = {} as Report['medals'];
  const slack = random ? 1.02 : 1.01;
  for (const aim of AIMS) {
    const b = best[aim]![aim];
    const ref = aim === 'time' ? l.limit : aim === 'energy' ? Math.max(best.time!.energy, best.vol!.energy, b * 1.3) : Math.max(best.time!.vol, best.energy!.vol, b * 1.3);
    const elite = b * slack;
    let gold = Math.max(elite * 1.01, b + (ref - b) * 0.2);
    let silver = Math.max(gold * 1.02, b + (ref - b) * 0.55);
    if (l.n >= 3 && gold >= uniform[aim]) {
      gold = uniform[aim] * 0.996;
      if (gold <= elite) checks.push(`uniform ${aim} too close to best`);
      silver = Math.max(silver, gold * 1.02);
    }
    medals[aim] = [aim === 'time' ? l.limit : Infinity, silver, gold, elite].map((x) => (x === Infinity ? 0 : round(x, aim))) as [number, number, number, number];
  }
  const same = (a: Design, b: Design): boolean =>
    a.vessels.length === b.vessels.length && a.vessels.filter((v, i) => Math.abs(v.size - b.vessels[i]!.size) >= 1).length < Math.min(3, a.vessels.length / 2);
  if (l.n >= 3) {
    if (same(best.time!.design, best.energy!.design)) checks.push('time and energy share a network');
    if (same(best.time!.design, best.vol!.design)) checks.push('time and vessels share a network');
    if (same(best.energy!.design, best.vol!.design)) checks.push('energy and vessels share a network');
  }
  let fair: Report['fair'] = null;
  if (random) {
    const rs = FAIR.map((s) => evaluate(task, best.time!.design, s));
    const ts = rs.map((r) => r.time);
    fair = { ok: rs.filter((r) => r.completed).length, min: Math.min(...ts), max: Math.max(...ts) };
    if (fair.ok < 20) checks.push(`only ${fair.ok}/20 seeds completed`);
  }
  return { id: l.id, n: l.n, name: l.name, best: best as Record<Aim, Best>, uniform, ignore, medals, fair, checks };
}

function round(x: number, aim: Aim): number {
  return aim === 'energy' ? Math.ceil(x * 100) / 100 : Math.ceil(x);
}
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const sizes = (d: Design): string => d.vessels.map((v) => v.size).join('');

function markdown(rs: Report[]): string {
  const rows = (f: (r: Report) => string): string => rs.map(f).join('\n');
  const bad = rs.filter((r) => r.checks.length);
  return `# Balance report

Written by \`npm run bot\`. The bot plays without upgrades. It starts from sensible layouts, hill-climbs over vessel
sizes, valves and rule values, and judges every design with a full simulated run at the game's own time step.

**${bad.length ? `${bad.length} level(s) need attention: ${bad.map((r) => `${r.name} (${r.checks.join(', ')})`).join('; ')}` : 'All checks pass on all 21 levels.'}**

## 1. Every level is solvable, and the three goals want different networks

Vessel sizes are listed in drawing order. Time is the event clock, energy is heart work, vessels is blood held.

| # | Level | Limit | Fastest | Most efficient | Smallest |
|---|---|---|---|---|---|
${rows((r) => `| ${r.n} | ${r.name} | ${clock(r.medals.time[0])} | ${clock(r.best.time.time)} · \`${sizes(r.best.time.design)}\` | ${r.best.energy.energy.toFixed(2)} kJ · \`${sizes(r.best.energy.design)}\` | ${r.best.vol.vol.toFixed(0)} mL · \`${sizes(r.best.vol.design)}\` |`)}

## 2. One width everywhere does not earn gold (from level 3)

Best result of any network with a single size, using the best valves and rules found, against the gold target.

| # | Level | Time: uniform / gold | Energy: uniform / gold | Vessels: uniform / gold |
|---|---|---|---|---|
${rows((r) => `| ${r.n} | ${r.name} | ${(['time', 'energy', 'vol'] as const).map((a) => `${r.uniform[a] === Infinity || r.uniform[a] === null ? 'fails' : a === 'time' ? clock(r.uniform[a]) : r.uniform[a].toFixed(a === 'energy' ? 2 : 0)} / ${a === 'time' ? clock(r.medals[a][2]) : r.medals[a][2]}`).join(' | ')} |`)}

## 3. Ignoring the lesson fails or costs time

The bot optimises everything else, so this is the best anyone can do while ignoring the lesson. The bar is 2% slower or a failed level.

| # | Level | Ignored lesson | Result |
|---|---|---|---|
${rs.filter((r) => r.ignore).map((r) => `| ${r.n} | ${r.name} | ${r.ignore!.what} | ${r.ignore!.result} |`).join('\n')}

## 4. Medal targets

Bronze is finishing within the limit. Elite is the bot's best plus 1% (2% where chance plays a part).

| # | Level | Time S / G / E | Energy S / G / E (kJ) | Vessels S / G / E (mL) |
|---|---|---|---|---|
${rows((r) => `| ${r.n} | ${r.name} | ${r.medals.time.slice(1).map(clock).join(' / ')} | ${r.medals.energy.slice(1).join(' / ')} | ${r.medals.vol.slice(1).join(' / ')} |`)}

## 5. Random levels are fair

The fastest design, trained on 4 seeds, played on 20 seeds it has never seen.

| # | Level | Completed | Fastest | Slowest |
|---|---|---|---|---|
${rs.filter((r) => r.fair).map((r) => `| ${r.n} | ${r.name} | ${r.fair!.ok} / 20 | ${clock(r.fair!.min)} | ${clock(r.fair!.max)} |`).join('\n')}
`;
}

const self = fileURLToPath(import.meta.url);
if (process.send) {
  process.on('message', (id: string) => {
    const t = Date.now();
    const r = play(LEVELS.find((l) => l.id === id)!);
    process.send!({ r: JSON.parse(JSON.stringify(r)), s: (Date.now() - t) / 1000 });
  });
} else {
  const only = process.argv.slice(2);
  const queue = LEVELS.filter((l) => !only.length || only.includes(l.id)).map((l) => l.id);
  // heavy levels first, so the workers finish together
  queue.sort((a, b) => LEVELS.find((l) => l.id === b)!.organs.length - LEVELS.find((l) => l.id === a)!.organs.length);
  const done: Report[] = [];
  await Promise.all(Array.from({ length: Math.max(1, cpus().length) }, () => new Promise<void>((resolve) => {
    const w = fork(self, [], { execArgv: process.execArgv });
    const next = (): void => {
      const id = queue.shift();
      if (id) w.send(id);
      else { w.kill(); resolve(); }
    };
    w.on('message', (m: { r: Report; s: number }) => {
      done.push(m.r);
      const r = m.r;
      console.log(`${r.n} ${r.name}: ${clock(r.best.time.time)} | ${r.best.energy.energy.toFixed(2)} kJ | ${r.best.vol.vol.toFixed(0)} mL | lesson: ${r.ignore?.result ?? '-'} | ${r.checks.length ? '!! ' + r.checks.join(', ') : 'ok'} (${m.s.toFixed(0)} s)`);
      next();
    });
    next();
  })));
  done.sort((a, b) => a.n - b.n);
  if (!only.length) {
    writeFileSync('BALANCE.md', markdown(done));
    writeFileSync('src/content/medals.json', JSON.stringify(Object.fromEntries(done.map((r) => [r.id, r.medals])), null, 1));
    writeFileSync('tests/solutions.json', JSON.stringify(Object.fromEntries(done.map((r) => [r.id, Object.fromEntries(AIMS.map((a) => [a, r.best[a].design]))])), null, 0));
  }
  if (existsSync('BALANCE.md') && !only.length) console.log(readFileSync('BALANCE.md', 'utf8').split('\n')[5]);
}
