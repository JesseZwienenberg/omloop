import { levelById } from '../src/content/levels';
import { taskOf } from '../src/content/task';
import { evaluate } from '../src/sim/evaluate';
import { climb } from '../src/sim/optimizer';
import type { Rule } from '../src/sim/types';
import { startFor } from './setup';
const T: Record<string, Rule[]> = {
  heart: [{ sensor: 'heart', cmp: 'above', value: 120, act: { kind: 'valve', group: 'gut', to: 0.1 }, until: 110 }],
  leg: [{ sensor: 'oxygen', organ: 'leg', cmp: 'below', value: 90, act: { kind: 'valve', group: 'gut', to: 0.1 }, until: 97 }],
  pressure: [{ sensor: 'pressure', cmp: 'below', value: 100, act: { kind: 'valve', group: 'gut', to: 0.1 }, until: 120 }],
  none: [],
};
for (const id of process.argv.slice(2)) {
  const l = levelById(id)!; const task = taskOf(l); const seeds = [1, 2, 3];
  for (const [n, rules] of Object.entries(T)) {
    let best: any = null;
    for (const size of [5, 6, 7]) {
      const s = startFor(id, Object.keys((await import('../src/content/layouts')).LAYOUTS[id]!)[0]!);
      s.design.rules = [...structuredClone(rules), ...s.design.rules.filter((r) => r.act.kind === 'valve' && r.act.group !== 'gut')];
      s.design.vessels.forEach((v) => (v.size = size));
      const c = climb(task, s.design, { aim: 'time', seeds, ties: s.ties, maxEvals: 900 });
      if (!best || c.cost < best.cost) best = c;
    }
    const r = seeds.map((s) => evaluate(task, best.design, s, 0.1));
    console.log(id, n, best.cost.toFixed(0), r.map((x) => x.time.toFixed(0) + '/' + x.goals.map((g) => g.toFixed(2))).join(' '), best.design.vessels.map((v: any) => v.size).join(''), JSON.stringify(best.design.plan), best.design.rules.map((x: any) => `${x.value.toFixed(0)}→${x.act.to}~${x.until?.toFixed(0)}`).join(' '));
  }
}
