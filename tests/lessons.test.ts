import { describe, expect, it } from 'vitest';
import { layout, LAYOUTS } from '../src/content/layouts';
import { LESSONS } from '../src/content/lessons';
import { levelById } from '../src/content/levels';
import { taskOf } from '../src/content/task';
import { phaseViews } from '../src/game/challenge';
import { asleep, loose, stepOf, trunk, type Situation } from '../src/game/coach';
import { Editor } from '../src/game/editor';
import { bottlenecks, connected } from '../src/sim/diagnose';
import { cloneDesign, compile, parseLayout, type Design } from '../src/sim/design';
import { evaluate } from '../src/sim/evaluate';
import { condFor, steady } from '../src/sim/steady';

/** What the play screen would tell the lesson about this network. */
function situation(id: string, d: Design, read: string[] = []): Situation {
  const l = levelById(id)!;
  const t = taskOf(l);
  const net = compile(d, t.ports, t.organs, t.body);
  const v = phaseViews(t.ev).reduce((a, b) => (b.hard > a.hard ? b : a));
  const c = condFor(net, v.int, undefined);
  const s = steady(net, c);
  const reach = connected(net);
  const r = net.closed ? evaluate(t, d) : null;
  const b = d.vessels.length ? bottlenecks(net, c, [], false)[0] : undefined;
  return {
    design: d, organs: l.organs, fed: reach.in, drained: reach.out, sat: s.organs.map((o) => o.sat), forecast: r && { completed: r.completed, time: r.time },
    loose: loose(d), best: b && b.gain > 0.004 ? { vessel: d.vessels[b.index]!.id, step: b.step, name: 'it' } : null, read: new Set(read), limit: l.limit,
  };
}
const step = (id: string, d: Design, read: string[] = []): string => LESSONS[id]!.steps[stepOf(LESSONS[id]!, situation(id, d, read))]!.id;
const everything = (id: string): string[] => LESSONS[id]!.steps.map((s) => s.id);

describe('lessons', () => {
  it('belong to levels that exist and carry networks between levels with the same legs', () => {
    for (const [id, l] of Object.entries(LESSONS)) {
      expect(levelById(id), id).toBeTruthy();
      if (l.carry) expect(levelById(l.carry)!.n).toBe(levelById(id)!.n - 1);
    }
  });
  it('walk through level 1 one action at a time', () => {
    expect(step('first-beat', parseLayout(''))).toBe('out');
    expect(step('first-beat', parseLayout('a: A > legR.i = 5'))).toBe('way-back');
    expect(step('first-beat', parseLayout('a: A > legR.i = 5; v: legR.o > (15,96) > V = 5'))).toBe('start');
  });
  it('ask for a wider trunk only when there is one', () => {
    const d = layout(LAYOUTS['two-legs']!.trunk!, 5).design;
    expect(step('two-legs', d)).toBe('numbers');
    expect(step('two-legs', d, ['numbers'])).toBe('widen-a');
    trunk(d, 'a')!.size = 7;
    expect(step('two-legs', d, ['numbers'])).toBe('widen-v');
    trunk(d, 'v')!.size = 7;
    expect(step('two-legs', d, ['numbers'])).toBe('start');
    expect(step('two-legs', layout(LAYOUTS['two-legs']!.split!, 5).design, ['numbers'])).toBe('start');
  });
  it('go back to the right step after a vessel is removed', () => {
    const d = layout(LAYOUTS['two-legs']!.trunk!, 7).design;
    d.vessels = d.vessels.filter((v) => v.b !== 'legR.i');
    expect(step('two-legs', d, ['numbers'])).toBe('branch');
  });
  it('never say Start to a network that is too slow, and always know a way out', () => {
    for (const id of ['two-legs', 'uphill', 'long-walk'])
      for (const text of Object.values(LAYOUTS[id]!)) {
        const d = layout(text, 3).design;
        let n = 0;
        for (; n < 60; n++) {
          const s = situation(id, d, everything(id));
          const l = LESSONS[id]!;
          const now = l.steps[stepOf(l, s)]!;
          if (now.id === 'start') {
            expect(s.forecast!.completed, id).toBe(true);
            break;
          }
          const v = d.vessels.find((x) => x.id === now.aim!(s).spot);
          expect(v, `${id} ${now.id}`).toBeTruthy();
          v!.size += now.id.startsWith('widen') ? 1 : now.id.startsWith('thin') ? -1 : s.best!.step;
        }
        expect(n, id).toBeLessThan(60);
      }
  });
  it('notice a vessel that hangs on nothing, and hide what has no step yet', () => {
    const legs = LAYOUTS.uphill!.trunk!;
    const wrong = layout(legs + 'a: cor.i > (12,30) > brain.i;', 6).design;
    const id = wrong.vessels.find((v) => v.b === 'brain.i' || v.a === 'brain.i')!.id;
    expect(loose(wrong)).toEqual([id]);
    expect(loose(layout(LAYOUTS['long-walk']!.trunk!, 6).design)).toEqual([]);
    const l = LESSONS['long-walk']!;
    expect([...asleep(l, situation('long-walk', layout('', 6).design))]).toEqual(['brain', 'cor']);
    expect([...asleep(l, situation('long-walk', layout(legs, 6).design))]).toEqual(['cor']);
    expect([...asleep(l, situation('long-walk', wrong))]).toEqual([]);
  });
  it('never let a beginner draw from organ to organ', () => {
    const e = new Editor(taskOf(levelById('long-walk')!).ports);
    const [brain, cor, A] = ['brain.i', 'cor.i', 'A'].map((name) => ({ type: 'port' as const, name, at: e.ports[name]! }));
    expect(e.snapEnd(brain!, cor!.at, 3, 30)).toMatchObject({ name: 'cor.i' });
    e.simple = true;
    expect(e.snapEnd(brain!, cor!.at, 3, 30)).toBeNull();
    expect(e.whyNot(brain!, cor!.at, 3)).toMatch(/start at the big {red} dot/);
    expect(e.snapEnd(brain!, A!.at, 3, 30)).toMatchObject({ name: 'A' });
    e.asleep = new Set(['cor']);
    e.wanted = new Set(['A']);
    expect(e.snapStart(cor!.at, 7.5)).toMatchObject({ name: 'A' });
  });
  it('show in level 3 that too wide is worse', () => {
    const demo = LESSONS.uphill!.steps.find((s) => s.demo)!.demo!;
    for (const text of Object.values(LAYOUTS.uphill!)) {
      const d = layout(text, 6).design;
      const wide = cloneDesign(d);
      demo.change(wide);
      const [a, b] = [situation('uphill', d), situation('uphill', wide)];
      expect(Math.min(...b.sat)).toBeLessThan(Math.min(...a.sat) - 0.1);
    }
  });
});
