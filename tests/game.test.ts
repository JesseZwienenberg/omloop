import { describe, expect, it } from 'vitest';
import { anatomy, portsFor } from '../src/content/anatomy';
import { LEVELS } from '../src/content/levels';
import { taskOf } from '../src/content/task';
import { ADAPTATIONS, train } from '../src/content/training';
import { decodeDesign, encodeDesign } from '../src/game/codec';
import { Editor, link, type Snap } from '../src/game/editor';
import { daily, wave } from '../src/game/generate';
import { medal, targetsOf } from '../src/game/medals';
import { freshSave, migrate } from '../src/game/save';
import { BODY } from '../src/sim/body';
import type { Design } from '../src/sim/design';
import { evaluate } from '../src/sim/evaluate';
import solutions from './solutions.json';

const sol = solutions as unknown as Record<string, Record<'time' | 'energy' | 'vol', Design>>;
const port = (e: Editor, name: string): Snap => ({ type: 'port', name, at: e.ports[name]! });

describe('campaign', () => {
  it('has 21 levels with ports that exist', () => {
    expect(LEVELS).toHaveLength(21);
    for (const l of LEVELS) for (const o of l.organs) expect(anatomy(l.sport).organs[o], `${l.id} ${o}`).toBeDefined();
  });
  it.each(LEVELS.map((l) => [l.n, l.id, l] as const))('%i %s is won by the bot’s network without upgrades, with an elite time', (_, id, l) => {
    const r = evaluate(taskOf(l), sol[id]!.time, 1);
    expect(r.completed).toBe(true);
    expect(medal(targetsOf(id), 'time', r.time)).toBeGreaterThanOrEqual(l.ev.phases.some((p) => p.random) ? 3 : 4);
  });
  it('keeps the three goals apart from level 3 on', () => {
    for (const l of LEVELS.slice(2)) {
      const s = (k: 'time' | 'energy' | 'vol'): string => sol[l.id]![k].vessels.map((v) => v.size).join('');
      expect(new Set([s('time'), s('energy'), s('vol')]).size, l.id).toBe(3);
    }
  });
});

describe('editor', () => {
  const make = (): Editor => {
    const e = new Editor(portsFor('walk', ['legL', 'legR']));
    e.add(port(e, 'A'), port(e, 'legL.i'), [[4, 70], [0, 90]]);
    return e;
  };
  it('splits a vessel for a branch and heals it when the branch goes', () => {
    const e = make();
    const v = e.design.vessels[0]!;
    const c = e.curveOf(v);
    const at = c[Math.floor(c.length * 0.6)]!;
    const from = e.snapStart(at, 6)!;
    expect(from.type).toBe('vessel');
    const b = e.add(from, port(e, 'legR.i'), [[3, 105]])!;
    expect(e.design.vessels).toHaveLength(3);
    e.remove(b.id);
    expect(e.design.vessels).toHaveLength(1);
    expect(Object.keys(e.design.nodes)).toHaveLength(0);
  });
  it('undoes and redoes every step', () => {
    const e = make();
    const one = JSON.stringify(e.design);
    const p = e.proposeReturn('legL')!;
    e.add(p.from, p.to, p.pts, p.size);
    const two = JSON.stringify(e.design);
    e.undo();
    expect(JSON.stringify(e.design)).toBe(one);
    e.undo();
    expect(e.design.vessels).toHaveLength(0);
    e.redo();
    e.redo();
    expect(JSON.stringify(e.design)).toBe(two);
  });
  it('only links what makes sense', () => {
    const e = make();
    const ok = (a: string, b: string): boolean => 'kind' in link(port(e, a), port(e, b));
    expect(ok('A', 'legL.i')).toBe(true);
    expect(ok('legL.i', 'A')).toBe(true);
    expect(ok('legL.o', 'V')).toBe(true);
    expect(ok('legL.o', 'legR.i')).toBe(true);
    expect(ok('A', 'V')).toBe(false);
    expect(ok('A', 'legL.o')).toBe(false);
    expect(ok('V', 'legL.i')).toBe(false);
    expect(ok('legL.i', 'legL.o')).toBe(false);
  });
});

describe('codes and saves', () => {
  it('a shared code gives the same result', () => {
    for (const id of ['five-k', 'the-match', 'hyrox']) {
      const l = LEVELS.find((x) => x.id === id)!;
      const t = taskOf(l);
      const code = encodeDesign(sol[id]!.time);
      const d = decodeDesign(code, t.ports)!;
      const a = evaluate(t, sol[id]!.time, 3);
      const b = evaluate(t, d, 3);
      expect(Math.abs(a.time / b.time - 1)).toBeLessThan(0.01);
      expect(d.rules).toHaveLength(sol[id]!.time.rules.length);
    }
  });
  it('rejects damaged codes and drops organs that are not here', () => {
    const code = encodeDesign(sol['five-k']!.time);
    expect(decodeDesign(code.slice(0, -4) + 'AAAA', portsFor('run', []))).toBeNull();
    expect(decodeDesign('hello', portsFor('run', []))).toBeNull();
    const d = decodeDesign(code, portsFor('walk', ['legL', 'legR']))!;
    expect(d.vessels.some((v) => /brain|skin|gut|cor/.test(v.a + v.b))).toBe(false);
  });
  it('migrates old saves and refuses strange ones', () => {
    expect(migrate({ version: 1, points: 4, levels: { uphill: { done: true, slots: [{ junk: 1 }] } } })).toMatchObject({ version: 2, points: 4, levels: { uphill: { done: true, slots: [null, null, null] } } });
    expect(migrate({ version: 99 })).toBeNull();
    expect(migrate('x')).toBeNull();
    expect(migrate(JSON.parse(JSON.stringify(freshSave())))).toEqual(freshSave());
  });
});

describe('modes', () => {
  it('builds the same day twice, and the bot can win it', { timeout: 60000 }, () => {
    for (const date of ['2026-12-25', '2027-01-03', '2027-02-14']) {
      const a = daily(date);
      expect(JSON.stringify(daily(date))).toBe(JSON.stringify(a));
      expect(evaluate(taskOf(a.level), a.proof, 1).completed).toBe(true);
    }
  });
  it('makes endless waves repeatable and rising', () => {
    expect(JSON.stringify(wave(5, 4))).toBe(JSON.stringify(wave(5, 4)));
    const load = (n: number): number => Math.max(...wave(5, n).level.ev.phases.map((p) => (p.int.legs ?? 0) * 2.3 + (p.int.arms ?? 0) * 1.1));
    expect(load(12)).toBeGreaterThan(load(1));
  });
  it('never changes the base body when training', () => {
    const before = JSON.stringify(BODY);
    for (const a of ADAPTATIONS) train(BODY, [a.id]);
    expect(JSON.stringify(BODY)).toBe(before);
  });
});
