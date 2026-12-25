// Plays the game the way a person does: by touch, in a phone-sized Chrome. Start `npm run preview` first.
import { phone } from './touch.mjs';

const LEVEL = { 1: 'first-beat', 2: 'two-legs', 3: 'uphill', 4: 'long-walk', 5: 'warm-up', 6: 'overheating', 7: 'second-hand', 8: 'five-k', 9: 'sprint', 10: 'after-lunch', 11: 'rally', 12: 'long-deuce', 13: 'the-match', 14: 'arms-first', 15: 'cold-water', 16: 'hold-breath', 17: 'fifteen-hundred', 18: 'sled', 19: 'full-body', 20: 'compromised', 21: 'hyrox' };
const done = { slots: [null, null, null], slot: 0, done: true, natural: {}, trained: {}, attempts: [], tries: 1 };
const saveUpTo = (n) => ({ version: 2, points: 0, owned: [], loadout: [], codex: [], codexNew: [], daily: {}, levels: Object.fromEntries(Object.entries(LEVEL).filter(([k]) => Number(k) < n).map(([, id]) => [id, done])) });
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${info ? '  ' + info : ''}`); };

const width = Number(process.argv.find((a) => a.startsWith('--w='))?.slice(4) ?? 412);
const height = width === 360 ? 740 : 915;
const only = process.argv.filter((a) => /^\d+$/.test(a)).map(Number);
const want = (n) => !only.length || only.includes(n);
const tag = width === 412 ? '' : `-${width}`;

const answer = async (P, yes) => { if (await P.page.locator('#return-yes').count()) await P.tap(yes ? '#return-yes' : '#return-no'); };
/** Sizes by what a vessel touches. */
const setSizes = async (P, rule) => {
  const d = await P.design();
  for (let i = 0; i < d.vessels.length; i++) {
    const v = d.vessels[i];
    const n = rule(v.a + ' ' + v.b + ' ' + v.kind, v);
    if (n && n !== v.size) { const w = await P.size(i, n); if (w) check(`size vessel ${v.a}>${v.b}`, false, w); }
  }
};
const gotIt = async (P) => { const b = P.page.locator('#say button'); if (await b.count() && /Got it/.test(await b.first().textContent())) await b.first().tap(); await P.wait(200); };
const BRAIN = async (P) => { await P.draw('A', [11, 46], [9, 30], 'brain.i'); await answer(P, true); };

if (want(1)) {
  console.log('Level 1, as a new player');
  const P = await phone({ width, height });
  const t = Date.now();
  await P.shot('home' + tag);
  await P.tap('#continue');
  await P.shot('l1-start' + tag);
  await P.draw('A', [4, 82], 'legR.i');
  await P.shot('l1-return' + tag);
  await answer(P, true);
  const r = await P.run(1);
  check('finished', r.done, r.medals.join(', '));
  check('within 60 seconds of opening', Date.now() - t < 60000, `${((Date.now() - t) / 1000).toFixed(0)} s`);
  await P.shot('l1-result' + tag);
  await P.tap('#next');
  await P.wait(600);
  check('next level opens', /Two Legs/.test(await P.page.locator('.title b').textContent()));
  check('no console errors', !P.problems.length, P.problems.join(' | '));
  await P.close();
}
if (want(3)) {
  console.log('Level 3, fail on purpose first');
  const P = await phone({ width, height, save: saveUpTo(3) });
  await P.tap('#continue');
  await gotIt(P);
  await P.draw('A', [2, 80], [-2, 98], 'legL.i');
  await answer(P, true);
  await P.draw([-1.6, 95], 'legR.i');
  await answer(P, true);
  await setSizes(P, () => 9);
  const bad = await P.run();
  check('nine everywhere faints', bad.fail === 'pressure', bad.text);
  await P.shot('l3-fail' + tag);
  await P.tap('#improve');
  await setSizes(P, (s) => (/^A| V /.test(s) ? 8 : 7));
  await P.shot('l3-fixed' + tag);
  const good = await P.run();
  check('a balanced network finishes', good.done, good.medals.join(', '));
  await P.shot('l3-result' + tag);
  await P.tap('#pareto').catch(() => {});
  check('no console errors', !P.problems.length, P.problems.join(' | '));
  await P.close();
}
if (want(7)) {
  console.log('Level 7, second-hand blood with a bypass');
  const P = await phone({ width, height, save: saveUpTo(7) });
  await P.tap('#continue');
  await gotIt(P);
  await P.draw('A', [3, 65], [-1, 98], 'legL.i');
  await answer(P, false);
  await P.draw([-1, 94], 'legR.i');
  await answer(P, false);
  await P.draw('legL.o', [-21, 110], 'skinL.i');
  await P.draw('legR.o', [21, 110], 'skinR.i');
  await P.draw('skinL.o', [-14, 84], [-7, 72], 'V');
  await P.draw('skinR.o', [14, 84], [-3, 82], [-8.5, 76]);
  await P.shot('l7-series' + tag);
  await P.draw([-20.5, 111], [-11, 102], [-8, 90], [-10, 80]);
  await P.draw([20.5, 111], [10, 102], [4, 88], [1, 83]);
  await BRAIN(P);
  const d = await P.design();
  check('bypasses joined', d.vessels.filter((v) => v.kind === 'v').length >= 9, `${d.vessels.length} vessels`);
  await setSizes(P, (s, v) => (/brain/.test(s) ? 1 : /^A|V/.test(s) ? 8 : /leg.\.i/.test(s) ? 7 : v.kind === 'a' ? 7 : /leg.\.o/.test(s) ? 7 : 6));
  await P.shot('l7-ready' + tag);
  const r = await P.run();
  check('finished', r.done, `${r.title} ${r.text} ${r.medals.join(', ')}`);
  await P.shot('l7-result' + tag);
  check('no console errors', !P.problems.length, P.problems.join(' | '));
  await P.close();
}
if (want(11)) {
  console.log('Level 11, a reflex for the gut');
  const P = await phone({ width, height, save: saveUpTo(11) });
  await P.tap('#continue');
  await gotIt(P);
  await P.draw('A', [3, 65], [-1, 98], 'legL.i');
  await answer(P, true);
  await P.draw([-1, 95], 'legR.i');
  await answer(P, true);
  await BRAIN(P);
  await P.draw([-0.6, 89], 'gut.i');
  await answer(P, true);
  await setSizes(P, (s) => (/brain/.test(s) ? 1 : /gut/.test(s) ? 5 : /^A|V/.test(s) ? 8 : 7));
  await P.tap('#reflexes');
  await P.tap('#add-rule');
  await P.shot('l11-rule' + tag);
  await P.tap('#rule-sheet .head button');
  await P.shot('l11-ready' + tag);
  await P.tap('#start');
  await P.tap('#x1');
  await P.wait(9000);
  await P.shot('l11-run' + tag);
  await P.tap('#x4');
  await P.page.waitForSelector('#result', { timeout: 240000 });
  await P.wait(300);
  check('finished', await P.page.locator('#result').getAttribute('data-done') === 'true', await P.page.locator('#result').textContent());
  await P.tap('#replay');
  await P.wait(300);
  await P.shot('l11-replay' + tag);
  check('no console errors', !P.problems.length, P.problems.join(' | '));
  await P.close();
}
if (want(21)) {
  console.log('Level 21, the whole body');
  const P = await phone({ width, height, save: saveUpTo(21) });
  await P.tap('#continue');
  await gotIt(P);
  await P.shot('l21-empty' + tag);
  await P.draw('A', [3, 65], [-1, 98], 'legL.i');
  await answer(P, false);
  await P.draw([-1, 94], 'legR.i');
  await answer(P, false);
  await P.draw('legL.o', [-21, 110], 'skinL.i');
  await P.draw('legR.o', [21, 110], 'skinR.i');
  await P.draw('skinL.o', [-14, 84], [-6, 76], 'V');
  await P.draw('skinR.o', [14, 84], [0, 84], [-7, 77]);
  await P.draw([-20.5, 111], [-11, 102], [-10, 83]);
  await P.draw([20.5, 111], [10, 102], [4, 85]);
  await BRAIN(P);
  await P.draw('A', 'cor.i');
  await answer(P, false);
  await P.draw('cor.o', 'V');
  await P.draw('A', 'torso.i');
  await answer(P, false);
  await P.draw('torso.o', [16, 63], [3, 61], 'V');
  await P.draw('A', [15, 51], 'armR.i');
  await answer(P, false);
  await P.draw('armR.o', [24, 66], [4, 64.5], 'V');
  await P.draw('A', [0, 61], [-14, 52], 'armL.i');
  await answer(P, false);
  await P.draw('armL.o', [-24, 65], 'V');
  await P.draw([1, 78], 'liver.i');
  await answer(P, false);
  await P.draw('liver.o', [-13, 61], 'V');
  await P.shot('l21-drawn' + tag);
  await setSizes(P, (s, v) => (/brain|liver/.test(s) ? 1 : /cor|torso/.test(s) ? 2 : /arm/.test(s) ? 4 : /skin/.test(s) ? 4 : /^A|V/.test(s) ? 8 : /leg/.test(s) ? 6 : v.kind === 'a' ? 7 : 5));
  await P.tap('#valves');
  await P.shot('l21-valves' + tag);
  await P.tap('#valve-sheet .head button');
  await P.shot('l21-ready' + tag);
  await P.tap('#start');
  await P.wait(12000);
  await P.shot('l21-run' + tag);
  await P.tap('#x4');
  await P.page.waitForSelector('#result', { timeout: 300000 });
  await P.wait(400);
  check('finished', await P.page.locator('#result').getAttribute('data-done') === 'true', await P.page.locator('#result').textContent());
  await P.shot('l21-result' + tag);
  check('no console errors', !P.problems.length, P.problems.join(' | '));
  await P.close();
}
console.log(failed ? `${failed} check(s) failed` : 'All playtests passed');
process.exit(failed ? 1 : 0);
