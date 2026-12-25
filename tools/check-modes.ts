/** Endless and daily sanity: how far does the bot get, and is every day solvable? */
import { autoLayout } from '../src/content/layouts';
import { taskOf } from '../src/content/task';
import { train } from '../src/content/training';
import { BUDGET_STEP, daily, ENDLESS_ORGANS, FIRST_BUDGET, offer, starter, wave } from '../src/game/generate';
import { compile } from '../src/sim/design';
import { evaluate } from '../src/sim/evaluate';
import { climb } from '../src/sim/optimizer';
const ties = autoLayout(ENDLESS_ORGANS, 'hyrox').ties;
for (let seed = 1; seed <= 6; seed++) {
  let d = starter(); const perks: string[] = []; let out = '';
  for (let n = 1; n <= 30; n++) {
    const w = wave(seed, n); const task = taskOf(w.level, (b) => train(b, perks));
    const raw = evaluate(task, d, 1, 0.1);
    const maxVol = FIRST_BUDGET + BUDGET_STEP * (n - 1);
    const c = climb(task, d, { aim: 'time', ties, maxEvals: 350, maxVol });
    const r = evaluate(task, c.design, 1); out += `${n}${raw.completed ? '' : '·'}${w.twist ? w.twist.id[0] + w.twist.id[1] : ''}:${(r.time / w.level.limit * 100) | 0} `;
    if (!r.completed) { out += r.fail ?? 'slow'; break; }
    d = c.design; perks.push(offer(seed, n)[0]!);
  }
  if (seed === 1) { const w = wave(1, 1); const t = taskOf(w.level); console.log('starter vol', compile(starter(), t.ports, t.organs, t.body).vesselVolume); }
  console.log('seed', seed, out);
}
for (let i = 0; i < 14; i++) {
  const date = `2026-12-${String(12 + i).padStart(2, '0')}`; const t = Date.now(); const x = daily(date);
  console.log(date, x.level.name, '|', x.level.intro, '|', JSON.stringify(x.targets), `${Date.now() - t} ms`);
}
