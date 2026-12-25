import { describe, expect, it } from 'vitest';
import { migrate, freshSave } from '../src/game/save';
import { LESSONS, World } from '../src/world/days';
import { CAP, Network } from '../src/world/network';
import { DEEPEST, depthOf, gateOf, PART_IDS, zone } from '../src/world/places';

const leg = (): Network => {
  const n = new Network();
  n.parts = ['legR'];
  n.free = 'legR';
  return n;
};
const straight = (n: Network, a: string, b: string, size = 1): void => void n.add(a, b, [n.at(a), n.at(b)], 'legR', size);

describe('the network', () => {
  it('feeds a place through a line, up to what the line carries', () => {
    const n = leg();
    straight(n, 'legR', 'legR.0');
    n.solve();
    expect(n.ok('legR.0')).toBe(true);
    expect(n.short.get('legR.1')).toBe('none');
  });
  it('shares a line that is too thin fairly, and names that line', () => {
    const n = leg();
    straight(n, 'legR', 'legR.0');
    straight(n, 'legR.0', 'legR.1');
    n.solve();
    expect(n.got.get('legR.0')).toBe(1.5);
    expect(n.got.get('legR.1')).toBe(1.5);
    expect([...n.jams]).toEqual([n.lines[0]!.id]);
    n.lines[0]!.size = 2;
    n.solve();
    expect(n.jams.size).toBe(0);
    expect(n.ok('legR.1')).toBe(true);
  });
  it('uses a second way around a full line', () => {
    const n = leg();
    straight(n, 'legR', 'legR.0');
    straight(n, 'legR.0', 'legR.1');
    straight(n, 'legR', 'legR.1');
    n.solve();
    expect(n.ok('legR.0') && n.ok('legR.1')).toBe(true);
  });
  it('keeps blood: what goes into a junction comes out, and no line carries too much', () => {
    const w = new World();
    w.jump(LESSONS.length);
    const n = w.net;
    n.solve();
    for (const id of Object.keys(n.joins)) {
      const net = n.lines.reduce((s, l) => s + (l.b === id ? n.flow.get(l.id)! : 0) - (l.a === id ? n.flow.get(l.id)! : 0), 0);
      expect(net).toBeCloseTo(0, 9);
    }
    for (const l of n.lines) expect(Math.abs(n.flow.get(l.id)!)).toBeLessThanOrEqual(CAP[l.size]!);
  });
  it('says so when the heart is the limit', () => {
    const w = new World();
    w.jump(LESSONS.length);
    w.net.work = {};
    w.net.heart = 20;
    w.net.fit(9);
    expect(w.net.pumped).toBe(20);
    expect([...w.net.short.values()].every((s) => s === 'heart')).toBe(true);
  });
  it('splits a line, and closes it again when the branch goes', () => {
    const n = leg();
    straight(n, 'legR', 'legR.0');
    const j = n.split(n.lines[0]!, [12, 108]);
    straight(n, j, 'legR.1');
    expect(n.lines).toHaveLength(3);
    n.remove(n.lines[2]!);
    expect(n.lines).toHaveLength(1);
    expect(Object.keys(n.joins)).toHaveLength(0);
  });
  it('leads a line around the places it passes', () => {
    const n = leg();
    const pts = n.around([n.at('legR'), n.at('legR.2')], 'legR', ['legR', 'legR.2']);
    for (const p of ['legR.0', 'legR.1']) for (const q of pts) expect(Math.hypot(q[0] - n.at(p)[0], q[1] - n.at(p)[1])).toBeGreaterThan(zone('legR').r * 1.3);
  });
  it('copies a leg to the other side and an organ to one like it', () => {
    const w = new World();
    w.jump(3);
    w.net.parts = PART_IDS;
    expect(w.net.twin('legL')).toBe('legR');
    w.net.copy('legR', 'legL');
    expect(w.net.lines.filter((l) => l.zone === 'legL')).toHaveLength(5);
    w.net.opened = new Set(['legR.0', 'legR.1']);
    w.net.example('legR.0');
    w.net.copy('legR.0', 'legR.1');
    w.net.fit(9);
    expect(w.net.ok('legR.1')).toBe(true);
  });
});

describe('the week', () => {
  it('starts every lesson with enough vessel for a sensible network', () => {
    for (let k = 0; k < LESSONS.length; k++) {
      const w = new World();
      w.jump(k + 1);
      expect(w.net.used, `lesson ${k}`).toBeLessThan(LESSONS[k]!.stock * 0.88);
      expect(w.net.used, `lesson ${k}`).toBeGreaterThan(LESSONS[k]!.stock * 0.5);
    }
  });
  it('can be played for ten weeks, going deeper all the time', () => {
    const w = new World();
    w.jump(LESSONS.length);
    let missed = 0;
    const log: string[] = [];
    for (let d = 1; d <= 70; d++) {
      w.net.fit(w.max);
      if (w.left < 0 || !w.fed) missed++;
      // a day that is not fully built still pays, so nobody gets stuck
      w.endDay();
      for (let i = 0; i < 40; i++) {
        const heart = w.tomorrow.need > w.heart;
        const full = Math.max(...w.net.lines.map((l) => l.size)) >= w.max && w.net.jams.size > 0;
        if (heart || w.left < w.stock * 0.14 || full) {
          if (!w.buy(heart ? 'heart' : full ? 'max' : 'stock')) break;
          continue;
        }
        const next = w.net.zones().flatMap((z) => zone(z).places).find((p) => w.canOpen(p.id));
        if (!next || !w.openUp(next.id)) break;
        const twin = w.net.twin(next.id);
        if (twin) w.net.copy(twin, next.id);
        else w.net.example(next.id);
      }
      if ([1, 2, 3, 5, 7, 14, 21, 30, 50, 70].includes(d)) log.push(`day ${d}: open ${w.net.opened.size} deep ${w.deepest} lines ${w.net.lines.length} heart ${w.heart} stock ${w.stock} left ${w.left} energy ${w.energy} missed ${missed}`);
      w.startDay();
    }
    if (process.env.SHOW) console.log(log.join('\n'));
    expect(w.net.opened.size).toBeGreaterThan(40);
    expect(w.deepest).toBeGreaterThanOrEqual(3);
    expect(missed).toBeLessThan(25);
  }, 20_000);
  it('solves a body that is opened all the way in a blink', () => {
    const w = new World();
    w.jump(LESSONS.length);
    for (let go = true; go; ) {
      go = false;
      for (const z of w.net.zones()) for (const p of zone(z).places) if (depthOf(p.id) < DEEPEST && !w.net.opened.has(p.id)) { w.net.opened.add(p.id); w.net.example(p.id); go = true; }
    }
    for (const l of w.net.lines) l.size = l.zone === 'body' ? 9 : 4;
    w.net.heart = 400;
    const t = performance.now();
    w.net.solve();
    const ms = performance.now() - t;
    if (process.env.SHOW) console.log(`${w.net.lines.length} lines, ${w.net.leaves().length} places, ${ms.toFixed(0)} ms`);
    expect(w.net.lines.length).toBeGreaterThan(300);
    expect(ms).toBeLessThan(400);
  });
  it('survives saving and loading', () => {
    const w = new World();
    w.jump(LESSONS.length);
    w.energy = 50;
    w.openUp('legR.0');
    const save = { ...freshSave(), world: w.save() };
    const back = new World(migrate(JSON.parse(JSON.stringify(save)))!.world);
    expect(back.save()).toEqual(w.save());
    expect(back.net.linked.has(gateOf('legR.0'))).toBe(true);
  });
});
