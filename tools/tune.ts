/** Fast tuning loop: best time / energy / vessels per level plus the lesson check. */
import { LEVELS } from '../src/content/levels';
import { LAYOUTS } from '../src/content/layouts';
import { taskOf } from '../src/content/task';
import { evaluate } from '../src/sim/evaluate';
import { climb, type Aim } from '../src/sim/optimizer';
import { IGNORE, startFor } from './setup';
const ids = process.argv.slice(2);
for (const l of LEVELS) {
  if (ids.length && !ids.includes(l.id)) continue;
  const task = taskOf(l);
  const seeds = l.ev.phases.some((p) => p.random) ? [1, 2, 3] : [1];
  const t0 = Date.now();
  let best = null as null | { design: import('../src/sim/design').Design; cost: number };
  let start = null as null | ReturnType<typeof startFor>;
  const per: string[] = [];
  for (const name of Object.keys(LAYOUTS[l.id]!)) {
    const s = startFor(l.id, name);
    let b = null as typeof best;
    for (const size of [4, 6]) {
      s.design.vessels.forEach((v) => (v.size = size));
      const c = climb(task, s.design, { aim: 'time', seeds, ties: s.ties, maxEvals: 700 });
      if (!b || c.cost < b.cost) b = c;
    }
    per.push(`${name} ${b!.cost.toFixed(0)}`);
    if (!best || b!.cost < best.cost) { best = b; start = s; }
  }
  const show = (d: typeof best): string => {
    const r = seeds.map((s) => evaluate(task, d!.design, s, 0.1));
    const m = (k: Aim): string => (r.reduce((a, x) => a + x[k], 0) / r.length).toFixed(1);
    return `${r.every((x) => x.completed) ? 'ok' : 'NO'} t${m('time')} e${m('energy')} v${m('vol')} [${d!.design.vessels.map((v) => v.size).join('')}] ${JSON.stringify(d!.design.plan)}${d!.design.rules.map((x) => ` ${x.sensor}${x.cmp === 'above' ? '>' : '<'}${x.value.toFixed(1)}→${x.act.kind === 'valve' ? x.act.to : ''}~${x.until?.toFixed(1)}`).join('')}`;
  };
  const e = climb(task, best!.design, { aim: 'energy', seeds, ties: start!.ties, maxEvals: 700 });
  const v = climb(task, best!.design, { aim: 'vol', seeds, ties: start!.ties, maxEvals: 700 });
  console.log(`\n${l.n} ${l.id} limit ${l.limit} floor ${l.ev.phases.reduce((a, p) => a + p.work + (p.random ? p.random.work + p.random.rest : 0), 0)} (${per.join(', ')})`);
  console.log('  time   ', show(best)); console.log('  energy ', show(e)); console.log('  vol    ', show(v));
  const ig = IGNORE[l.id];
  if (ig) {
    const x = ig.design(l);
    let c = climb(task, x.design, { aim: 'time', seeds, ties: x.ties, maxEvals: 700, ...ig.opts });
    console.log(`  ignore (${ig.what})`, show(c));
  }
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
