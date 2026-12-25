/** Quick look at one level while tuning: npx tsx tools/probe.ts <level> [layout] */
import { LEVELS } from '../src/content/levels';
import { LAYOUTS, layout } from '../src/content/layouts';
import { taskOf } from '../src/content/task';
import { evaluate } from '../src/sim/evaluate';
const only = process.argv[2];
for (const l of LEVELS) {
  if (only && l.id !== only) continue;
  const task = taskOf(l);
  for (const [name, text] of Object.entries(LAYOUTS[l.id]!)) {
    const row = [];
    for (let s = 1; s <= 9; s++) {
      const r = evaluate(task, layout(text, s).design, 1, 0.1);
      row.push(r.fail ? `${r.fail}@${(r.progress * 100) | 0}` : `${r.time | 0}${r.completed ? '*' : ''}${r.goals.map((g) => ' g' + g.toFixed(2)).join('')}`);
    }
    console.log(`${l.n} ${l.id}/${name} limit ${l.limit}, real ${(l.limit / l.ev.timeScale) | 0}s:  ` + row.join(' | '));
  }
}
