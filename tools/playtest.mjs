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
const justApp = process.argv.includes('app');
const want = (n) => (justApp ? false : !only.length || only.includes(n));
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
const stepId = (P) => P.page.locator('#say').getAttribute('data-step');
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
  check('asks for the way back', await stepId(P) === 'way-back');
  await P.draw('legR.o', [15, 96], [-3, 80], 'V');
  check('then points at Start', await stepId(P) === 'start');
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
if (want(2)) {
  console.log('Level 2, doing only what the lesson says');
  const P = await phone({ width, height, save: saveUpTo(2) });
  await P.tap('#continue');
  await P.wait(600);
  const steps = [];
  for (let i = 0; i < 14; i++) {
    const id = await stepId(P);
    steps.push(id);
    if (id === 'start') break;
    if (await P.page.locator('#coach-next').count()) await P.tap('#coach-next');
    else if (/^(widen|tune)/.test(id)) {
      const at = await P.page.evaluate(() => { const p = window.omloop.current; const v = p.editor.design.vessels.find((x) => x.id === window.omloop.scene.spot); const c = p.editor.curveOf(v); return c[c.length >> 1]; });
      await P.tapAt(at);
      await P.setSize(id === 'tune' ? 6 : 7);
      await P.wait(250);
      await P.shot(`l2-${id}${tag}`);
      await P.tap('#done');
    } else {
      const g = await P.page.evaluate(() => Array.from(window.omloop.scene.ghost.rest));
      await P.draw(...g.flatMap((x, k) => (k % 6 === 0 || k === g.length - 2 ? [[x, g[k + 1]]] : [])));
      await answer(P, true);
    }
    await P.wait(300);
  }
  check('the lesson leads to Start', steps.at(-1) === 'start', steps.join(' '));
  const r = await P.run();
  check('and that finishes', r.done, r.medals.join(', '));
  await P.shot('l2-result' + tag);

  // somebody who drew it their own way and meets the lesson later
  await P.close();
  const Q = await phone({ width, height, save: { ...saveUpTo(2), levels: { ...saveUpTo(2).levels, 'two-legs': { ...done, done: false, tries: 0, slots: [{ nodes: {}, plan: {}, rules: [], next: 5, vessels: [
    { id: 'v1', a: 'A', b: 'legL.i', kind: 'a', size: 5, pts: [[2, 85]] }, { id: 'v2', a: 'A', b: 'legR.i', kind: 'a', size: 5, pts: [[8, 85]] },
    { id: 'v3', a: 'legL.o', b: 'V', kind: 'v', size: 5, pts: [[-16, 100]] }, { id: 'v4', a: 'legR.o', b: 'V', kind: 'v', size: 5, pts: [[14, 100], [0, 80]] }] }, null, null] } } } });
  await Q.tap('#continue');
  await Q.wait(600);
  check('own network: no drawing steps', await stepId(Q) === 'numbers');
  await Q.tap('#coach-next');
  await Q.wait(300);
  check('own network: told it is fast enough', await stepId(Q) === 'start', await Q.page.locator('#say').textContent());
  await Q.shot('l2-own' + tag);
  await Q.tap('#more');
  await Q.tap('#skip-lesson');
  check('the lesson can be skipped', await stepId(Q) === null && await Q.page.locator('#lens-flow').count() === 1);
  await Q.tap('#more');
  await Q.tap('#explain');
  check('and asked for again', await stepId(Q) !== null);
  check('no console errors', !Q.problems.length, Q.problems.join(' | '));
  await Q.close();

  // finished before there were lessons
  const O = await phone({ width, height, save: { ...saveUpTo(3) } });
  await O.tap('#campaign');
  await O.tap('#level-2');
  await O.wait(600);
  check('a level finished long ago still gets its lesson', await stepId(O) === 'first-leg');
  await O.close();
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
if (want(4)) {
  console.log('Level 4, with a vessel on the wrong dot');
  const legs = JSON.parse((await import('node:fs')).readFileSync('tests/solutions.json', 'utf8')).uphill.time;
  legs.vessels.push({ id: 'v90', a: 'cor.i', b: 'brain.i', kind: 'a', size: 6, pts: [[12, 28]] });
  const save = saveUpTo(4);
  save.levels['long-walk'] = { ...done, done: false, tries: 0, slots: [{ ...legs, next: 91 }, null, null] };
  const P = await phone({ width, height, save });
  const names = async () => (await P.design()).vessels.map((v) => `${v.a}>${v.b}`);
  await P.tap('#continue');
  await P.wait(700);
  check('says that the vessel gets no blood', await stepId(P) === 'loose');
  await P.shot('l4-loose' + tag);
  await P.tap('#coach-next');
  await P.wait(300);
  check('takes it away and asks again', await stepId(P) === 'feed-brain' && !(await names()).includes('cor.i>brain.i'));
  check('the dot of the heart muscle is out of sight', await P.page.evaluate(() => window.omloop.scene.asleep.has('cor')));
  await P.shot('l4-brain' + tag);
  await P.draw([-30, 40], [-30, 70]);
  check('a line from nowhere is explained', /Start where/.test(await P.page.locator('.slip').textContent()));
  await P.draw('brain.i', [12, 28], [14, 34]);
  check('so is a line that stops halfway', /Not there yet/.test(await P.page.locator('.slip').textContent()));
  await P.shot('l4-slip' + tag);
  await P.draw([9.8, 48], [17, 42], [12, 28], 'brain.i');
  await answer(P, true);
  check('a finger beside the big dot still finds it', (await names()).includes('A>brain.i'), (await names()).join(' '));
  for (let i = 0; i < 8 && await stepId(P) !== 'start'; i++) {
    const id = await stepId(P);
    if (await P.page.locator('#coach-next').count()) await P.tap('#coach-next');
    else if (id === 'feed-cor') { await P.shot('l4-cor' + tag); await P.draw('A', 'cor.i'); await answer(P, true); }
    else {
      const at = await P.page.evaluate(() => { const p = window.omloop.current; const v = p.editor.design.vessels.find((x) => x.id === window.omloop.scene.spot); const c = p.editor.curveOf(v); return c[c.length >> 1]; });
      await P.tapAt(at);
      await P.setSize(id.startsWith('thin') ? 2 : 6);
      await P.tap('#done');
    }
    await P.wait(300);
  }
  check('the lesson leads to Start', await stepId(P) === 'start', (await names()).join(' '));
  await P.shot('l4-ready' + tag);
  const r = await P.run();
  check('and that finishes', r.done, r.text);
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
  await setSizes(P, (s) => (/brain/.test(s) ? 1 : /gut/.test(s) ? 5 : /^A|V/.test(s) ? 7 : 6));
  await P.shot('l11-drawn' + tag);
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
  await P.draw('skinR.o', [14, 84], [0, 85], [-9.5, 81.5]);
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
  await setSizes(P, (s, v) => (/brain|liver/.test(s) ? 1 : /cor|torso/.test(s) ? 2 : /arm/.test(s) ? 4 : /skin/.test(s) ? 4 : /^A|V/.test(s) ? 7 : /leg/.test(s) ? 6 : v.kind === 'a' ? 6 : 5));
  if (process.env.DUMP) console.log(JSON.stringify((await P.design()).vessels.map((v) => `${v.a}>${v.b}=${v.size}`)), JSON.stringify((await P.design()).nodes));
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
if (!only.length || justApp) {
  console.log('A new version while the game is open');
  const { readFileSync, writeFileSync } = await import('node:fs');
  const P = await phone({ width, height, sw: true, save: saveUpTo(3) });
  const { page } = P;
  const old = readFileSync('dist/sw.js', 'utf8');
  const deploy = async () => {
    writeFileSync('dist/sw.js', readFileSync('dist/sw.js', 'utf8').replace(/'omloop-[^']*'/, `'omloop-${Date.now()}'`));
    await page.evaluate(() => { window.before = true; return navigator.serviceWorker.getRegistration().then((r) => r.update()); }).catch(() => {});
  };
  const fresh = () => page.waitForFunction(() => !!window.omloop && !window.before, null, { timeout: 15000 }).then(() => true, () => false);
  try {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
    await P.wait(500);
    check('the first visit does not restart', !(await page.evaluate(() => window.omloop.update.ready)));
    await deploy();
    check('restarts by itself on the title screen', await fresh());
    await P.wait(700);
    await P.tap('#campaign');
    await P.tap('#level-2');
    await P.wait(700);
    await deploy();
    await page.waitForFunction(() => window.omloop.update.ready, null, { timeout: 15000 });
    await P.wait(700);
    check('never restarts inside a level', await page.evaluate(() => window.before === true) && await page.locator('#start').count() === 1);
    await page.evaluate(() => window.omloop.current.c.next());
    check('restarts between two levels', await fresh());
    await P.wait(900);
    check('and goes on in the next level', /Uphill/.test(await page.locator('.title b').textContent()));
    check('with progress kept', await page.evaluate(() => window.omloop.store.data.levels['two-legs'].done));
  } finally {
    writeFileSync('dist/sw.js', old);
  }
  await P.close();
}
if (!only.length || justApp) {
  console.log('The app around the game');
  const P = await phone({ width, height, sw: true, save: { ...saveUpTo(12), points: 6 } });
  const { page } = P;
  const back = async () => { await page.evaluate(() => history.back()); await P.wait(450); };
  await page.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then((r) => !!r.active), null, { timeout: 20000 });
  await P.wait(1200);

  // training: buy, use, and see it counted
  await page.locator('.modes button', { hasText: 'Training' }).tap();
  await page.locator('.card button', { hasText: '3 pts' }).first().tap();
  await P.wait(200);
  check('adaptation bought and active', await page.locator('.card.on').count() === 1);
  await P.shot('training' + tag);
  await back();
  check('Android back returns to the title', await page.locator('#continue').count() === 1);

  // endless: a wave, a perk, and the run survives a restart
  await page.locator('.modes button', { hasText: 'Endless' }).tap();
  await P.tap('#endless-new');
  await P.tap('#endless-go');
  await P.wait(700);
  const w = await P.run();
  check('endless wave 1 with the starter network', w.done, w.text);
  await P.shot('endless-result' + tag);
  await P.tap('#next');
  await page.locator('[data-perk]').first().tap();
  await P.wait(400);
  check('wave 2 is ready', /Wave 2/.test(await page.locator('.card h2').first().textContent()));
  await P.shot('endless' + tag);
  await page.evaluate(() => window.omloop.store.flush());

  // aeroplane mode: reload without any network
  await P.context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => !!window.omloop, null, { timeout: 20000 }).catch(() => {});
  check('starts in aeroplane mode', await page.locator('#continue').count() === 1);
  await P.wait(500);
  await page.locator('.modes button', { hasText: 'Endless' }).tap();
  await P.wait(300);
  check('the endless run is still there', /Wave 2/.test(await page.locator('.card h2').first().textContent()));
  await P.tap('#back');

  // daily, offline, generated and proven on the phone
  await page.locator('.modes button', { hasText: 'Daily' }).tap();
  await page.waitForSelector('#daily-go', { timeout: 60000 });
  await P.shot('daily' + tag);
  await P.tap('#daily-go');
  await P.wait(600);
  check('daily opens', await page.locator('#start').count() === 1);
  await back();
  await back();

  // sandbox
  await page.locator('.modes button', { hasText: 'Sandbox' }).tap();
  await P.shot('sandbox' + tag);
  await P.tap('#sandbox-go');
  await P.wait(600);
  const s = await P.run();
  check('sandbox run ends with an answer', !!s.title, `${s.title} ${s.text}`);
  await P.tap('#improve');

  // pinch zoom, bend by holding, codes, undo
  const z = await page.evaluate(() => window.omloop.scene.cam.s);
  await P.settle();
  await P.touch('touchStart', [[150, 400], [250, 400]]);
  for (let i = 1; i <= 8; i++) await P.touch('touchMove', [[150 - i * 8, 400], [250 + i * 8, 400]]);
  await P.touch('touchEnd', []);
  await P.wait(150);
  check('two fingers zoom', await page.evaluate(() => window.omloop.scene.cam.s) > z * 1.5);
  await page.evaluate(() => window.omloop.scene.fit(false));
  const before = JSON.stringify((await P.design()).nodes);
  const node = Object.values((await P.design()).nodes)[0];
  const [nx, ny] = await P.screen(node);
  await P.touch('touchStart', [[nx, ny]]);
  await P.wait(450);
  for (let i = 1; i <= 6; i++) await P.touch('touchMove', [[nx + i * 4, ny - i * 3]]);
  await P.touch('touchEnd', []);
  await P.wait(200);
  check('hold and drag moves a junction', JSON.stringify((await P.design()).nodes) !== before);
  if (await page.locator('.sheet .solid').count()) await P.tap('.sheet .solid');
  await P.tap('#undo');
  check('undo puts it back', JSON.stringify((await P.design()).nodes) === before);
  await P.tap('#more');
  await P.shot('menu' + tag);
  await page.locator('.over button', { hasText: 'Copy code' }).tap();
  await P.wait(200);
  const code = await page.locator('textarea').inputValue();
  await page.locator('.over button', { hasText: 'Clear' }).tap();
  await P.wait(200);
  check('clear empties the body', (await P.design()).vessels.length === 0);
  await P.tap('#more');
  await page.locator('textarea').fill(code);
  await P.tap('#load-code');
  check('code brings it back', (await P.design()).vessels.length > 5, code.slice(0, 24) + '…');
  await back();
  await back();

  await page.locator('.modes button', { hasText: 'Codex' }).tap();
  await P.wait(200);
  check('codex cards opened by playing', await page.locator('.card .art').count() > 2);
  await P.shot('codex' + tag);
  await back();
  await page.locator('.modes button', { hasText: 'Settings' }).tap();
  for (const t of ['Colour-blind palette', 'Reduced motion', 'Larger text']) await page.locator('.switch', { hasText: t }).tap();
  await P.wait(200);
  await P.shot('settings' + tag);
  const [dl] = await Promise.all([page.waitForEvent('download'), P.tap('#export')]);
  const path = await dl.path();
  await page.evaluate(() => { window.omloop.store.data.points = 77; });
  await page.locator('input[type=file]').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(path) });
  await P.wait(400);
  check('export and import restore progress', await page.evaluate(() => window.omloop.store.data.points) === 3);
  await back();
  await P.tap('#campaign');
  await P.shot('map' + tag);
  await P.tap('#level-10');
  await P.wait(900);
  await P.shot('accessible' + tag);
  check('no console errors', !P.problems.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x)).length, P.problems.join(' | '));
  await P.close();
}
console.log(failed ? `${failed} check(s) failed` : 'All playtests passed');
process.exit(failed ? 1 : 0);
