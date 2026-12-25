import { describe, expect, it } from 'vitest';
import { HUMAN } from '../src/round/bodies';
import { FULL } from '../src/round/net';
import { DAY, LIVES, Round } from '../src/round/sim';
import { bodySpace } from '../src/round/space';
import { dist } from '../src/sim/geom';

const link = (r: Round, a: string, b: string, net = r.body): void => {
  const [p, q] = [net.nodes.get(a)!.p, net.nodes.get(b)!.p];
  expect(net.add(a, b, net.space.way(p, q))).not.toBeNull();
};
const day = (r: Round): void => {
  r.start();
  for (let i = 0; i < DAY * 21 && r.phase === 'day' && !r.over; i++) r.step(1 / 20);
};

describe('the long round', () => {
  it('leads every vessel through the body', () => {
    const s = bodySpace();
    const all = [HUMAN.hearts[0]!, HUMAN.stomach, ...HUMAN.sites.map((x) => x.p)];
    for (const a of all) for (const b of all) if (a !== b) expect(s.holds(s.way(a, b))).toBe(true);
    // straight from the right hand to the stomach would leave the body
    const hand = HUMAN.sites.find((x) => x.id === 'hand1')!.p;
    expect(s.holds([hand, HUMAN.stomach])).toBe(false);
    expect(dist(s.way(hand, HUMAN.stomach).at(-1)!, HUMAN.stomach)).toBeLessThan(0.01);
  });
  it('stands still while you plan, and pays energy for a good day', () => {
    const r = new Round(HUMAN, () => 0.5, true);
    r.step(5);
    expect(r.clock).toBe(0);
    link(r, 'heart0', 'thigh1');
    link(r, 'heart0', 'brain');
    day(r);
    expect([r.day, r.phase, r.lives, r.energy]).toEqual([2, 'plan', LIVES, 4]);
  });
  it('takes a life when an organ stays dry', () => {
    const r = new Round(HUMAN, () => 0.5);
    r.body.organs[0]!.has.air = 0;
    r.start();
    for (let i = 0; i < 20 * 21; i++) r.step(1 / 20);
    expect(r.lives).toBe(LIVES - 1);
    expect(r.body.organs[0]!.has.air).toBeLessThanOrEqual(FULL.air / 2);
  });
  it('rewards a fed heart with air cells, and survives saving', () => {
    const r = new Round(HUMAN, () => 0.5);
    r.energy = 20;
    link(r, 'heart0', 'thigh1');
    link(r, 'heart0', 'brain');
    expect(r.openUp('heart0')).toBe(true);
    const net = r.inside.get('heart0')!;
    for (const p of net.organs) link(r, 'air', p.id, net);
    day(r);
    expect(r.works.get('heart0')).toBe(3);
    expect(r.body.nodes.get('heart0')!.fleet).toBe(14);
    const saved = JSON.parse(JSON.stringify(r.save()));
    const again = new Round(HUMAN, () => 0.5, false, saved);
    expect(JSON.parse(JSON.stringify(again.save()))).toEqual(saved);
  });
});
