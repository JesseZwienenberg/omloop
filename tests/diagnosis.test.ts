import { describe, expect, it } from 'vitest';
import { layout, LAYOUTS } from '../src/content/layouts';
import { levelById } from '../src/content/levels';
import { taskOf } from '../src/content/task';
import { phaseViews } from '../src/game/challenge';
import { bottlenecks, diagnose } from '../src/sim/diagnose';
import { compile, parseLayout, type Design } from '../src/sim/design';
import { condFor, steady } from '../src/sim/steady';

function look(id: string, d: Design, valves = levelById(id)!.valves) {
  const l = levelById(id)!;
  const t = taskOf(l);
  const net = compile(d, t.ports, t.organs, t.body);
  const v = phaseViews(t.ev).reduce((a, b) => (b.hard > a.hard ? b : a));
  const c = condFor(net, v.int, d.plan[v.id], { need: v.need, weight: v.weight });
  return { net, c, g: diagnose(net, c, valves, true), organ: (i: number) => l.organs[i], t };
}
const good = (id: string, name: string): Design => {
  const d = layout(LAYOUTS[id]![name]!, 7).design;
  d.vessels.forEach((v) => (v.size = /brain/.test(v.a + v.b) ? 2 : /cor|gut/.test(v.a + v.b) ? 3 : /^A|V/.test(v.a + v.b) ? 8 : 7));
  return d;
};

describe('diagnosis', () => {
  it('points at the one vessel that was made too narrow', () => {
    for (const [id, name] of [['two-legs', 'trunk'], ['uphill', 'split'], ['long-walk', 'trunk'], ['five-k', 'second']] as const) {
      const n = good(id, name).vessels.length;
      for (let k = 0; k < n; k++) {
        const d = good(id, name);
        const v = d.vessels[k]!;
        // side branches to small organs, skin and its bypass are not the legs' own route
        if (/brain|cor|gut|skin/.test(v.a + v.b) || /^x/.test(v.a)) continue;
        v.size = 3;
        const { g, organ } = look(id, d);
        expect(g.cause, `${id} ${v.a}>${v.b}`).toBe('narrow');
        expect(d.vessels[g.vessel]!.id, `${id} ${v.a}>${v.b}`).toBe(v.id);
        expect(organ(g.organ)).toMatch(/^leg/);
      }
    }
  });
  it('blames open space when everything is wide', () => {
    const d = good('uphill', 'split');
    d.vessels.forEach((v) => (v.size = 9));
    expect(look('uphill', d).g.cause).toBe('too-open');
  });
  it('recognises spent blood', () => {
    // the right leg only gets what the left leg leaves behind
    const d = parseLayout('a: A > (0,85) > legL.i = 8; v: legL.o > (-14,130) > (0,128) > legR.i = 8; v: legR.o > (17,95) > V = 8');
    const { g, organ } = look('uphill', d);
    expect(g.cause).toBe('spent');
    expect(organ(g.organ)).toBe('legR');
  });
  it('sees missing supply and missing return', () => {
    const { g, organ } = look('two-legs', parseLayout('a: A > (4,85) > legR.i = 6; v: legR.o > (15,96) > V = 6'));
    expect([g.cause, organ(g.organ)]).toEqual(['no-supply', 'legL']);
    const r = look('first-beat', parseLayout('a: A > legR.i = 6'));
    expect([r.g.cause, r.organ(r.g.organ)]).toEqual(['no-return', 'legR']);
  });
  it('ranks changes by their true effect and leaves the network untouched', () => {
    const d = good('five-k', 'second');
    const { net, c } = look('five-k', d);
    const before = JSON.stringify(net.vessels);
    const list = bottlenecks(net, c, ['legs', 'gut', 'skin'], true);
    expect(JSON.stringify(net.vessels)).toBe(before);
    for (let i = 1; i < list.length; i++) expect(list[i - 1]!.gain).toBeGreaterThanOrEqual(list[i]!.gain);
    const s = steady(net, c);
    expect(s.pa).toBeGreaterThan(60);
  });
});
