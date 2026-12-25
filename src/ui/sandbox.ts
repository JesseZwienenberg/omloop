import type { Level } from '../content/levels';
import { autoLayout } from '../content/layouts';
import { BODY } from '../sim/body';
import type { Body, Group, Phase, Sport } from '../sim/types';
import type { App, Factory } from './app';
import { button, clear, h } from './dom';
import { Play } from './play';
import { slider } from './widgets';

interface Config {
  sport: Sport;
  organs: string[];
  speed: number;
  phases: { name: string; seconds: number; legs: number; arms: number; torso: number }[];
  body: Partial<Body>;
}
const START: Config = {
  sport: 'run', organs: ['brain', 'cor', 'legL', 'legR', 'skinL', 'skinR'], speed: 16,
  phases: [{ name: 'Phase 1', seconds: 300, legs: 0.7, arms: 0, torso: 0 }, { name: 'Phase 2', seconds: 500, legs: 1.2, arms: 0, torso: 0 }], body: {},
};
const SPORTS: [Sport, string][] = [['walk', 'Walk'], ['run', 'Run'], ['padel', 'Padel'], ['swim', 'Swim'], ['hyrox', 'Hyrox']];
const PARTS: [string, string[], Group | null][] = [
  ['Brain', ['brain'], null], ['Heart muscle', ['cor'], null], ['Legs', ['legL', 'legR'], 'legs'], ['Arms', ['armL', 'armR'], 'arms'], ['Torso', ['torso'], 'torso'],
  ['Gut', ['gut'], 'gut'], ['Liver', ['liver'], 'liver'], ['Skin', ['skinL', 'skinR'], 'skin'], ['Calf skin', ['calfL', 'calfR'], 'skin'],
];
type Knob = { key: 'blood' | 'stroke' | 'o2' | 'skinTemp' | 'hrTau' | 'hrMax' | 'pvHalf' | 'bedConductance' | 'wallConductance' | 'extraction' | 'startLactate' | 'glycogen'; name: string; min: number; max: number; step: number; text: (v: number) => string };
const KNOBS: Knob[] = [
  { key: 'blood', name: 'Blood', min: 4, max: 6.5, step: 0.1, text: (v) => `${v.toFixed(1)} L` },
  { key: 'stroke', name: 'Stroke of the heart', min: 0.08, max: 0.22, step: 0.01, text: (v) => `${Math.round((v / 0.14) * 100)}%` },
  { key: 'hrMax', name: 'Top heart rate', min: 140, max: 210, step: 5, text: (v) => `${v} bpm` },
  { key: 'hrTau', name: 'Heart reaction time', min: 1, max: 30, step: 1, text: (v) => `${v} s` },
  { key: 'pvHalf', name: 'Upright or lying down', min: 2, max: 7, step: 0.5, text: (v) => (v < 3.5 ? 'lying' : v > 4.5 ? 'very upright' : 'upright') },
  { key: 'o2', name: 'Oxygen in fresh blood', min: 0.12, max: 0.24, step: 0.01, text: (v) => `${Math.round(v * 1000)} mL/L` },
  { key: 'extraction', name: 'Extra extraction', min: 0, max: 0.12, step: 0.01, text: (v) => `+${Math.round(v * 100)}%` },
  { key: 'bedConductance', name: 'Capillary width', min: 0.5, max: 1.6, step: 0.05, text: (v) => `${Math.round(v * 100)}%` },
  { key: 'wallConductance', name: 'Vessel flow', min: 0.5, max: 2, step: 0.05, text: (v) => `${Math.round(v * 100)}%` },
  { key: 'skinTemp', name: 'Skin temperature', min: 8, max: 36, step: 1, text: (v) => `${v} °C` },
  { key: 'startLactate', name: 'Lactate at the start', min: 1, max: 15, step: 1, text: (v) => `${v} mmol/L` },
  { key: 'glycogen', name: 'Fuel at the start', min: 0.05, max: 1, step: 0.05, text: (v) => `${Math.round(v * 100)}%` },
];

function levelOf(c: Config): Level {
  const phases: Phase[] = c.phases.map((p, i) => ({ id: 's' + i, name: p.name, work: p.seconds, int: { legs: p.legs, arms: p.arms, torso: p.torso }, ramp: 2 }));
  const total = c.phases.reduce((a, p) => a + p.seconds, 0);
  return {
    id: 'sandbox', n: 98, chapter: -1, name: 'Sandbox', isEvent: true, sport: c.sport, organs: c.organs, body: c.body, meal: 1,
    ev: { timeScale: c.speed, phases }, intro: '', learned: '', hint: '', goals: [],
    valves: [...new Set(PARTS.filter((p) => p[2] && c.organs.includes(p[1][0]!)).map((p) => p[2]!))], slots: 6, limit: total * 4.9, points: 0,
  };
}

/** Everything unlocked: any organs, any event and the physics itself. */
export const sandbox = (app: App): Factory => () => {
  const { store, sound } = app;
  let c: Config = structuredClone(START);
  try {
    if (store.data.sandbox.config) c = { ...c, ...(JSON.parse(store.data.sandbox.config) as Config) };
  } catch { /* a damaged setup falls back to the default */ }
  const keep = (): void => {
    store.data.sandbox.config = JSON.stringify(c);
    store.save();
  };
  const box = h('div.col');
  const draw = (): void => {
    const chip = (label: string, on: boolean, f: () => void): HTMLElement => button(label, () => { sound.tap(); f(); keep(); draw(); }, { cls: on ? 'solid' : 'soft' });
    clear(box,
      button('Build and run', () => {
        keep();
        sound.tap();
        const key = 'sandbox-' + c.sport;
        const slot = store.level(key);
        slot.seen = true;
        slot.slots[slot.slot] ??= autoLayout(c.organs, c.sport, true, 5).design;
        // organs may have been switched off since the last visit
        const d = slot.slots[slot.slot]!;
        const ok = (n: string): boolean => !n.includes('.') || c.organs.includes(n.split('.')[0]!);
        d.vessels = d.vessels.filter((v) => ok(v.a) && ok(v.b));
        app.open(() => new Play(app, { key, mode: 'sandbox', level: levelOf(c), title: 'Sandbox', targets: null, perks: [], seed: (t) => t, nextLabel: 'Setup', next: () => app.back() }));
      }, { cls: 'start solid', id: 'sandbox-go' }),
      h('h3', 'Sport'), h('div.wrap', ...SPORTS.map(([id, n]) => chip(n, c.sport === id, () => (c.sport = id)))),
      h('h3', 'Organs'), h('div.wrap', ...PARTS.map(([n, ids]) => {
        const on = c.organs.includes(ids[0]!);
        return chip(n, on, () => {
          const rest = c.organs.filter((o) => !ids.includes(o));
          const next = on ? rest : [...c.organs, ...ids];
          if (next.some((o) => /^(leg|arm)|torso/.test(o))) c.organs = next;
          else app.toast('Keep at least one muscle.');
        });
      })),
      h('h3', 'Event'),
      ...c.phases.map((p, i) => h('div.card', h('div.row', h('h3.grow', p.name), c.phases.length > 1 ? button('Remove', () => { c.phases.splice(i, 1); c.phases.forEach((q, k) => (q.name = `Phase ${k + 1}`)); keep(); draw(); }, { icon: 'trash', cls: 'soft' }) : null),
        slider('Length', p.seconds, { min: 60, max: 1800, step: 30, text: (v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`, input: (v) => { p.seconds = v; keep(); } }),
        ...(['legs', 'arms', 'torso'] as const).filter((g) => c.organs.some((o) => o.startsWith(g.slice(0, 3)))).map((g) =>
          slider(g.charAt(0).toUpperCase() + g.slice(1), Math.round(p[g] * 100), { min: 0, max: 220, step: 5, text: (v) => (v === 0 ? 'rest' : `${v}%`), input: (v) => { p[g] = v / 100; keep(); } })))),
      c.phases.length < 8 ? button('Add a phase', () => { c.phases.push({ ...c.phases[c.phases.length - 1]!, name: `Phase ${c.phases.length + 1}` }); keep(); draw(); }, { cls: 'soft' }) : null,
      slider('Event clock', c.speed, { min: 1, max: 40, step: 1, text: (v) => `${v}× faster than the blood`, input: (v) => { c.speed = v; keep(); } }),
      h('h3', 'Physics'),
      h('div.card', ...KNOBS.map((k) => slider(k.name, (c.body[k.key] ?? BODY[k.key]) as number, { min: k.min, max: k.max, step: k.step, text: k.text, input: (v) => { c.body[k.key] = v; keep(); } })),
        button('Back to a normal body', () => { c.body = {}; keep(); draw(); }, { cls: 'soft' })));
  };
  draw();
  app.scene.dim = 0.25;
  app.scene.bare = true;
  return { el: h('div.screen.cover', h('div.bar', button(null, () => app.back(), { icon: 'back', cls: 'round', title: 'Back', id: 'back' }), h('h1.grow', 'Sandbox')), h('div.scroll', box)) };
};
