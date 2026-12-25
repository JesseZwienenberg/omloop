import { ADAPTATIONS, adaptation, loadoutSize } from '../content/training';
import { CHAPTERS, LEVELS, type Level } from '../content/levels';
import { LAYOUTS, layout } from '../content/layouts';
import { portsFor } from '../content/anatomy';
import { taskOf } from '../content/task';
import type { Challenge } from '../game/challenge';
import { CARDS } from '../game/codex';
import { BUDGET_STEP, daily, FIRST_BUDGET, offer, starter, today, TWISTS, wave, type Daily } from '../game/generate';
import { AIMS, medal, targetsOf } from '../game/medals';
import { hashSeed } from '../sim/rng';
import { compile } from '../sim/design';
import { condFor, steady } from '../sim/steady';
import * as palette from '../render/palette';
import { LESSONS } from '../world/days';
import { worldScreen } from '../world/play';
import type { App, Factory, Screen } from './app';
import { button, clear, clock, h, icon, svg, type IconName } from './dom';
import { Play } from './play';
import { sandbox } from './sandbox';
import { pip, toggle } from './widgets';

const bar = (app: App, title: string, ...right: (Node | null)[]): HTMLElement =>
  h('div.bar', button(null, () => app.back(), { icon: 'back', cls: 'round', title: 'Back', id: 'back' }), h('h1.grow', title), ...right);
const cover = (app: App, title: string, body: HTMLElement[], ...right: (Node | null)[]): HTMLElement => {
  app.scene.dim = 0.25;
  app.scene.bare = true;
  return h('div.screen.cover', bar(app, title, ...right), h('div.scroll.col', ...body));
};

const doneCount = (app: App): number => LEVELS.filter((l) => app.store.data.levels[l.id]?.done).length;
const unlocked = (app: App, l: Level): boolean => l.n === 1 || !!app.store.data.levels[l.id]?.done || !!app.store.data.levels[LEVELS[l.n - 2]!.id]?.done;
const nextLevel = (app: App): Level => LEVELS.find((l) => !app.store.data.levels[l.id]?.done) ?? LEVELS[LEVELS.length - 1]!;
const activePerks = (app: App): string[] => app.store.data.loadout.filter((id) => app.store.data.owned.includes(id));

// ------------------------------------------------------------------ campaign

export function openLevel(app: App, l: Level, swap = false): void {
  if (app.update.ready) {
    app.store.flush();
    app.update.restart(l.id);
    return;
  }
  const c: Challenge = {
    key: l.id, mode: 'campaign', level: l, title: `${l.n}. ${l.name}`, targets: targetsOf(l.id), perks: activePerks(app),
    seed: (tries) => hashSeed(l.id) + tries,
    nextLabel: l.n < LEVELS.length ? 'Next' : 'Done',
    next: () => {
      if (l.n < LEVELS.length) openLevel(app, LEVELS[l.n]!, true);
      else app.back();
    },
  };
  const f: Factory = () => new Play(app, c);
  if (swap) app.swap(f);
  else app.open(f);
}

export const home = (app: App): Factory => () => {
  const { scene, store, sound } = app;
  const n = nextLevel(app);
  const d = doneCount(app);
  // the title screen is alive: the bot's network for the last level reached, at an easy pace
  const demo = LEVELS[Math.max(0, d - 1)] && d > 3 ? LEVELS[d - 1]! : LEVELS.find((l) => l.id === 'five-k')!;
  const l = layout(Object.values(LAYOUTS[demo.id]!)[0]!, 5).design;
  l.vessels.forEach((v) => (v.size = /brain|cor|gut|liver|torso/.test(v.a + v.b) ? 3 : /^A|V$/.test(v.a + v.b) ? 7 : 5));
  const task = taskOf(demo);
  const net = compile(l, task.ports, task.organs, task.body);
  scene.running = true;
  scene.speed = 0.8;
  scene.effort = 0.35;
  scene.dim = 1;
  scene.bare = true;
  scene.lens = 'flow';
  scene.spot = null;
  scene.beckon.clear();
  scene.setGhost(null);
  scene.setAthlete(demo.sport, demo.organs);
  scene.setDesign(l, portsFor(demo.sport, demo.organs));
  scene.settle();
  scene.nodeIndex = net.index;
  scene.snap = steady(net, condFor(net, demo.ev.phases[0]!.int, undefined, { hr: 84 }));
  scene.snap.organs.forEach((o) => (o.sat = Math.max(o.sat, 0.9)));
  scene.onFrame = null;
  scene.onBeat = () => sound.beat(70, 90, 0.05);
  sound.mood(0.1, 0, 2);

  const all = d === LEVELS.length;
  const mode = (label: string, ic: IconName, go: () => void, locked: string | null, flag = false): HTMLElement =>
    button(label, () => {
      sound.tap();
      if (locked) app.toast(locked);
      else go();
    }, { icon: locked ? 'lock' : ic, cls: locked ? 'quiet' : '' }).appendChild(flag && !locked ? h('i.flag') : document.createTextNode('')).parentElement as HTMLElement;
  const day = store.data.daily[today()];
  const el = h('div.screen.home',
    h('header', h('div.row', h('span.logo.grow', 'OMLOOP')), h('p', 'Build the bloodstream of a whole body')),
    h('footer',
      button(null, () => { sound.wake(); sound.go(); app.open(worldScreen(app)); }, { cls: 'go solid', id: 'world' }),
      h('div.row',
        button(null, () => { sound.wake(); sound.go(); openLevel(app, n); }, { cls: 'soft grow', id: 'continue' }),
        button(null, () => { sound.tap(); app.open(campaign(app)); }, { cls: 'soft', id: 'campaign' })),
      h('div.modes',
        mode('Endless', 'loop', () => app.open(endless(app)), d >= 8 ? null : 'Opens after 5K, level 8.', !!store.data.endless.run && !store.data.endless.run.over),
        mode('Daily', 'day', () => app.open(dailyScreen(app)), d >= 8 ? null : 'Opens after 5K, level 8.', !day?.done),
        mode('Sandbox', 'sand', () => app.open(sandbox(app)), null),
        mode('Training', 'train', () => app.open(training(app)), d >= 4 ? null : 'Opens after The Long Walk, level 4.', canBuy(app)),
        mode('Codex', 'book', () => app.open(codex(app)), null, store.data.codexNew.length > 0),
        mode('Settings', 'gear', () => app.open(settings(app)), null))));
  const w = store.data.world;
  const where = !w ? 'One big body' : w.day ? `Day ${w.day}` : `Lesson ${Math.min(w.lesson + 1, LESSONS.length)}`;
  clear(el.querySelector('#world')!, h('span', h('small', w ? 'Continue' : 'Start'), where), icon('play'));
  clear(el.querySelector('#continue')!, all ? 'Classic levels: all done' : `Classic ${n.n}. ${n.name}`);
  clear(el.querySelector('#campaign')!, `${d} of ${LEVELS.length}`);
  requestAnimationFrame(() => {
    scene.inset = { top: (el.querySelector('header') as HTMLElement).offsetHeight, bottom: (el.querySelector('footer') as HTMLElement).offsetHeight - 26 };
    scene.fitWhole(false);
  });
  const onResize = (): void => {
    scene.resize();
    scene.fitWhole(false);
  };
  addEventListener('resize', onResize);
  return { el, leave: () => { removeEventListener('resize', onResize); scene.onBeat = null; } };
};

/** The level map is one long vessel, filled as far as you have come. */
const campaign = (app: App): Factory => () => {
  const W = 360;
  const sx = [92, 236, 268, 124];
  const at: { x: number; y: number }[] = [];
  let y = 0;
  const heads: { y: number; i: number }[] = [];
  let ch = -1;
  LEVELS.forEach((l, i) => {
    if (l.chapter !== ch) {
      ch = l.chapter;
      heads.push({ y: y + (ch ? 6 : 0), i: ch });
      y += ch ? 112 : 104;
    }
    at.push({ x: sx[i % 4]!, y });
    y += 84;
  });
  const H = y + 10;
  const d = doneCount(app);
  const path = (n: number): string => at.slice(0, n).reduce((s, p, i) => {
    if (!i) return `M${p.x} ${p.y}`;
    const q = at[i - 1]!;
    const m = (p.y - q.y) * 0.55;
    return `${s}C${q.x} ${q.y + m} ${p.x} ${p.y - m} ${p.x} ${p.y}`;
  }, '');
  const map = h('div.map', { style: `height:${H}px` },
    svg(`<svg viewBox="0 0 ${W} ${H}" height="${H}" preserveAspectRatio="none" fill="none" stroke-linecap="round"><path d="${path(LEVELS.length)}" stroke="#1b2439" stroke-width="16"/><path d="${path(Math.min(LEVELS.length, d + 1))}" stroke="var(--coral)" stroke-width="10"/></svg>`, 'trunk'));
  for (const c of heads) map.appendChild(h('div.chapter', { style: `top:${c.y}px` }, h('h2', CHAPTERS[c.i]!.name), h('p', CHAPTERS[c.i]!.line)));
  LEVELS.forEach((l, i) => {
    const s = app.store.data.levels[l.id];
    const open = unlocked(app, l);
    const p = at[i]!;
    const b = button(null, () => { app.sound.tap(); openLevel(app, l); }, { cls: `stop ${s?.done ? 'done' : open ? 'next' : ''} ${l.isEvent ? 'event' : ''}`, title: `${l.n}. ${l.name}`, disabled: !open, id: 'level-' + l.n });
    clear(b, open ? l.n : icon('lock'));
    b.style.left = `${(p.x / W) * 100}%`;
    b.style.top = `${p.y}px`;
    const right = p.x < W / 2;
    const best = s ? AIMS.map((a) => Math.max(medal(targetsOf(l.id), a, s.natural[a]), medal(targetsOf(l.id), a, s.trained[a]))) : [];
    map.append(b, h('div.stoplabel', { class: open ? '' : 'locked', style: `top:${p.y - (s?.done ? 22 : 11)}px;${right ? `left:calc(${(p.x / W) * 100}% + 46px)` : `right:calc(${100 - (p.x / W) * 100}% + 46px);text-align:right`}` }, h('b', l.name), s?.done ? h('span.pips', ...best.map(pip)) : null));
  });
  const el = cover(app, 'Levels', [map]);
  requestAnimationFrame(() => {
    const s = el.querySelector('.scroll')!;
    s.scrollTop = Math.max(0, at[Math.min(LEVELS.length - 1, d)]!.y - s.clientHeight / 2);
  });
  return { el };
};

// ------------------------------------------------------------------ training

const canBuy = (app: App): boolean => ADAPTATIONS.some((a) => !app.store.data.owned.includes(a.id) && a.cost <= app.store.data.points);
const training = (app: App): Factory => () => {
  const { store, sound } = app;
  const s = store.data;
  const size = loadoutSize(doneCount(app));
  const list = h('div.col');
  const points = h('b.num');
  const draw = (): void => {
    points.textContent = `${s.points} pts`;
    clear(list, h('p.mute', `Events earn points. ${s.loadout.length} of ${size} active. Scores with an active adaptation count as Trained, without any as Natural.`),
      ...ADAPTATIONS.map((a) => {
        const own = s.owned.includes(a.id);
        const on = s.loadout.includes(a.id);
        return h('div.card', { class: on ? 'on' : '' }, h('div.row', h('h3.grow', a.name),
          own ? button(on ? 'Active' : 'Use', () => {
            if (on) s.loadout = s.loadout.filter((x) => x !== a.id);
            else if (s.loadout.length >= size) return app.toast(`Only ${size} can be active. Switch one off first.`);
            else s.loadout.push(a.id);
            sound.tap();
            store.save();
            draw();
          }, { cls: on ? 'solid' : 'soft' }) : button(`${a.cost} pts`, () => {
            if (s.points < a.cost) return app.toast(`You need ${a.cost - s.points} more. Finish a new level to earn points.`);
            s.points -= a.cost;
            s.owned.push(a.id);
            if (s.loadout.length < size) s.loadout.push(a.id);
            sound.place();
            store.save();
            draw();
          }, { cls: s.points >= a.cost ? 'solid' : 'soft' })),
        h('p.pro', `+ ${a.gain}`), h('p.con', `− ${a.price}`));
      }));
  };
  draw();
  return { el: cover(app, 'Training', [list], points) };
};

// ------------------------------------------------------------------ endless

const endless = (app: App): Factory => () => {
  const { store, sound } = app;
  const e = store.data.endless;
  const body: HTMLElement[] = [];
  const run = e.run;
  if (e.bestWave) body.push(h('p.mute', `Best run: wave ${e.bestWave}, ${e.best} points`));
  if (!run || run.over) {
    if (run?.over) body.push(h('div.card', h('h2', `Out in wave ${run.wave}`), h('p', `${run.score} points with ${run.perks.length} adaptations.`)));
    body.push(h('p', 'One network, waves that keep getting harder. Every wave you may add a little vessel volume and pick an adaptation. One failed wave ends the run.'),
      button('New run', () => {
        sound.go();
        e.run = { seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0, wave: 1, score: 0, budget: FIRST_BUDGET, perks: [], design: starter(), offer: null, over: false };
        delete store.data.levels.endless;
        store.save();
        app.refresh();
      }, { cls: 'start solid', id: 'endless-new' }));
  } else if (run.offer) {
    body.push(h('p', `Wave ${run.wave - 1} cleared. The vessel budget grows to ${run.budget} mL. Pick one adaptation.`),
      ...run.offer.map((id) => {
        const a = adaptation(id)!;
        const n = run.perks.filter((p) => p === id).length;
        return h('button.card', { type: 'button', 'data-perk': id, onclick: () => {
          sound.place();
          run.perks.push(id);
          run.offer = null;
          store.save();
          app.refresh();
        } }, h('h3', a.name + (n ? ` ×${n + 1}` : '')), h('p.pro', `+ ${a.gain}`), h('p.con', `− ${a.price}`));
      }));
  } else {
    const w = wave(run.seed, run.wave);
    body.push(h('div.card', h('div.row', h('h2.grow', `Wave ${run.wave}`), h('b.num', `${run.score} pts`)),
      h('p', w.level.ev.phases.map((p) => p.name).join(', ')),
      w.twist ? h('p', { style: 'color:var(--amber)' }, `${w.twist.name}. ${w.twist.line}`) : h('p.mute', 'No surprises yet.'),
      h('p.mute.small', `${run.budget} mL of vessels · finish within ${clock(w.level.limit)}`)),
    button('Build and run', () => {
      sound.tap();
      const key = 'endless';
      const slot = store.level(key);
      slot.slots = [run.design, null, null];
      slot.slot = 0;
      slot.attempts = [];
      slot.natural = {};
      slot.trained = {};
      slot.seen = true;
      app.open(() => new Play(app, {
        key, mode: 'endless', level: w.level, title: `Wave ${run.wave}${w.twist ? ` · ${w.twist.name}` : ''}`, targets: null, perks: run.perks, maxVol: run.budget,
        seed: () => run.seed + run.wave, oneShot: true, nextLabel: 'Next wave',
        next: () => app.back(),
        onResult: (r) => {
          run.design = slot.slots[0] ?? run.design;
          if (r.completed) {
            run.score += Math.round(100 * run.wave * Math.max(1, (w.level.limit / r.time) * 1.2));
            run.wave++;
            run.budget += BUDGET_STEP;
            run.offer = offer(run.seed, run.wave);
          } else run.over = true;
          e.best = Math.max(e.best, run.score);
          e.bestWave = Math.max(e.bestWave, run.wave);
          store.save();
        },
      }));
    }, { cls: 'start solid', id: 'endless-go' }),
    run.perks.length ? h('p.mute.small', `Active: ${run.perks.map((p) => adaptation(p)!.name).join(', ')}`) : h('span'),
    button('Give up this run', () => {
      run.over = true;
      sound.drop();
      store.save();
      app.refresh();
    }, { cls: 'quiet' }));
  }
  return { el: cover(app, 'Endless', body) };
};

// ------------------------------------------------------------------ daily

const cache = new Map<string, Daily>();
function makeDaily(date: string): Promise<Daily> {
  const hit = cache.get(date);
  if (hit) return Promise.resolve(hit);
  return new Promise<Daily>((resolve) => {
    const direct = (): void => void setTimeout(() => resolve(daily(date)), 60);
    try {
      const w = new Worker(new URL('../game/daily.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (m: MessageEvent<Omit<Daily, 'twist'> & { twist: string }>) => {
        w.terminate();
        resolve({ ...m.data, twist: TWISTS.find((t) => t.id === m.data.twist)! });
      };
      w.onerror = () => {
        w.terminate();
        direct();
      };
      w.postMessage(date);
    } catch {
      direct();
    }
  }).then((d) => {
    cache.set(date, d);
    return d;
  });
}
const longDate = (d: string): string => new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

const dailyScreen = (app: App): Factory => () => {
  const { store, sound } = app;
  const box = h('div.col');
  let gone = false;
  const open = (date: string): void => {
    clear(box, h('div.card', h('h2', longDate(date)), h('p.mute', 'Building the body and letting the bot prove it can be done…')));
    void makeDaily(date).then((d) => {
      if (gone) return;
      const rec = store.data.daily[date];
      clear(box, h('div.card', h('h2', d.level.name), h('p.mute', longDate(date)), h('p', d.level.intro),
        h('p.mute.small', `${d.level.ev.phases.length > 1 ? d.level.ev.phases.map((p) => p.name).join(', ') + ' · ' : ''}finish within ${clock(d.level.limit)}`),
        rec?.done ? h('div.row', pip(rec.medal ?? 1), h('b.num', clock(rec.time!))) : h('span')),
      button(rec?.done ? 'Play again' : 'Play', () => {
        sound.tap();
        app.open(() => new Play(app, {
          key: d.level.id, mode: 'daily', level: d.level, title: d.level.name, targets: d.targets, perks: activePerks(app),
          seed: (t) => hashSeed(date) + t, nextLabel: 'Done', next: () => app.back(),
          onResult: (r) => {
            if (!r.completed) return;
            const o = store.data.daily[date];
            const m = Math.max(...AIMS.map((a) => medal(d.targets, a, r[a])));
            store.data.daily[date] = { done: true, time: Math.min(o?.time ?? Infinity, Math.round(r.time)), medal: Math.max(o?.medal ?? 0, m) };
            store.save();
          },
        }));
      }, { cls: 'start solid', id: 'daily-go' }));
    });
  };
  const days = Array.from({ length: 21 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const past = h('div.wrap', ...days.map((d, i) => {
    const r = store.data.daily[d];
    const b = button(i === 0 ? 'Today' : i === 1 ? 'Yesterday' : new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), () => { sound.tap(); open(d); box.scrollIntoView({ block: 'end' }); }, { cls: 'soft' });
    if (r?.done) b.appendChild(pip(r.medal ?? 1));
    return b;
  }));
  open(days[0]!);
  return { el: cover(app, 'Daily', [box, h('h3', { style: 'margin-top:10px' }, 'Earlier days'), past]), leave: () => (gone = true) };
};

// ------------------------------------------------------------------ codex and settings

const codex = (app: App): Factory => () => {
  const s = app.store.data;
  if (!s.codex.includes('simple')) s.codex.push('simple');
  const fresh = new Set(s.codexNew);
  s.codexNew = [];
  app.store.save();
  const open = CARDS.filter((c) => s.codex.includes(c.id)).sort((a, b) => Number(fresh.has(b.id)) - Number(fresh.has(a.id)));
  const shut = CARDS.filter((c) => !s.codex.includes(c.id));
  return { el: cover(app, 'Codex', [
    h('p.mute', `The real physiology behind the game. ${open.length} of ${CARDS.length} found.`),
    ...open.map((c) => h('div.card', h('div.art', svg(c.art, '')), h('h3', { style: 'margin-top:6px' }, fresh.has(c.id) ? `New: ${c.title}` : c.title), h('p', c.text))),
    ...shut.map((c) => h('div.card.locked', h('div.row', icon('lock'), h('div', h('h3', c.title), h('p.small', c.clue))))),
  ]) };
};

const settings = (app: App): Factory => () => {
  const { store, sound } = app;
  const s = store.data.settings;
  const set = (k: 'sound' | 'ambient' | 'haptics' | 'palette' | 'calm' | 'large' | 'autoReturn') => (v: boolean): void => {
    s[k] = v;
    store.save();
    app.applySettings(palette.setPalette);
    sound.wake();
    sound.tap();
  };
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => {
    const f = file.files?.[0];
    if (!f) return;
    void f.text().then((t) => {
      const ok = store.importText(t);
      app.applySettings(palette.setPalette);
      app.refresh();
      app.toast(ok ? 'Progress restored' : 'This is not an OMLOOP save file.');
    });
  } });
  const confirm = h('div');
  const el = cover(app, 'Settings', [
    h('div.card',
      toggle('Heartbeat and effects', s.sound, set('sound')), toggle('Ambient sound', s.ambient, set('ambient')), toggle('Vibration', s.haptics, set('haptics'))),
    h('div.card', toggle('Colour-blind palette', s.palette, set('palette')), toggle('Reduced motion', s.calm, set('calm')), toggle('Larger text', s.large, set('large'))),
    h('div.card', toggle('Suggest the way back when drawing', s.autoReturn, set('autoReturn'))),
    h('div.card', h('h3', 'Your progress'), h('p.mute.small', 'Saved on this phone only. Export a file before you switch phones or clear the browser.'),
      h('div.row', button('Export', () => {
        if (window.self !== window.top) {
          // embedded pages may not start downloads, so hand over the text instead
          void navigator.clipboard?.writeText(store.exportText()).then(() => app.toast('Save copied. Paste it into a text file ending in .json.', 4000)).catch(() => app.toast('Copying was blocked here.'));
          return;
        }
        const a = h('a', { href: URL.createObjectURL(new Blob([store.exportText()], { type: 'application/json' })), download: `omloop-${today()}.json` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        app.toast('Save file created');
      }, { cls: 'soft grow', id: 'export' }), button('Import', () => file.click(), { cls: 'soft grow', id: 'import' })), file,
      button('Erase everything', () => clear(confirm, h('p', 'This removes all levels, scores and networks. It cannot be undone.'),
        h('div.row', button('Keep', () => clear(confirm), { cls: 'solid grow' }), button('Erase', () => { store.reset(); app.reset(); app.toast('Progress erased'); }, { cls: 'soft grow' }))), { cls: 'quiet' }), confirm),
    h('p.mute.small', 'OMLOOP is a game, not medical advice. Fonts: Anybody and Mona Sans, both under the SIL Open Font License.'),
  ]);
  return { el } satisfies Screen;
};
