import { GROUP_NAME, SENSOR } from '../content/texts';
import type { PhaseView } from '../game/challenge';
import type { Group, OrganKind, Plan, Rule, Sensor } from '../sim/types';
import { button, h } from './dom';
import { head, select, slider } from './widgets';

/** Valve settings per phase. One phase at a time, so every slider is big enough for a thumb. */
export function valvePanel(o: {
  groups: Group[]; views: PhaseView[]; view: PhaseView; plan: Plan;
  close: () => void; pick: (v: PhaseView) => void; mark: () => void; change: () => void; redraw: () => void;
}): HTMLElement {
  const seen = new Set<string>();
  const phases = o.views.filter((v) => !seen.has(v.id) && seen.add(v.id));
  const cur = phases.find((p) => p.id === o.view.id)!;
  const p = (o.plan[cur.id] ??= {});
  let marked = false;
  return h('div.sheet', { id: 'valve-sheet' },
    head('Valves', o.close, phases.length > 1 ? 'Each phase has its own setting' : 'One setting for the whole event'),
    phases.length > 1 ? h('div.chips', ...phases.map((v) => button(v.name, () => o.pick(v), { cls: v === cur ? 'on' : '' }))) : null,
    h('div', ...o.groups.map((g) => slider(GROUP_NAME[g], Math.round((p[g] ?? 1) * 100), {
      min: 0, max: 100, step: 5, text: (v) => (v === 0 ? 'shut' : v === 100 ? 'open' : `${v}%`),
      input: (v) => {
        if (!marked) o.mark();
        marked = true;
        p[g] = v / 100;
        o.change();
      },
      done: () => (marked = false),
    }))),
    phases.length > 1 ? button('Use for all phases', () => {
      o.mark();
      for (const v of phases) o.plan[v.id] = { ...p };
      o.change();
      o.redraw();
    }, { cls: 'soft' }) : null);
}

const ORGAN_NAME: Record<OrganKind, string> = { brain: 'the brain', cor: 'the heart muscle', leg: 'the legs', arm: 'the arms', torso: 'the torso', gut: 'the gut', liver: 'the liver', skin: 'the skin' };

export function newRule(valves: Group[], kinds: OrganKind[]): Rule {
  const organ = kinds.includes('leg') ? 'leg' : kinds.includes('arm') ? 'arm' : kinds[0]!;
  const group = valves.includes('gut') ? 'gut' : valves[valves.length - 1]!;
  return { sensor: 'oxygen', organ, cmp: 'below', value: 80, act: { kind: 'valve', group, to: 0.1 }, until: 90 };
}

/** Reflexes as sentences: when, then, until. Only dropdowns and sliders. */
export function rulesPanel(o: {
  rules: Rule[]; slots: number; valves: Group[]; kinds: OrganKind[]; phases: number;
  close: () => void; mark: () => void; change: () => void; redraw: () => void;
}): HTMLElement {
  const edit = (f: () => void, redraw = true): void => {
    o.mark();
    f();
    o.change();
    if (redraw) o.redraw();
  };
  const card = (r: Rule, i: number): HTMLElement => {
    const s = SENSOR[r.sensor];
    const max = r.sensor === 'phase' ? o.phases : s.max;
    const until = r.until ?? r.value;
    const gap = Math.abs(until - r.value);
    const show = (v: number): string => `${s.step < 1 ? v.toFixed(1) : v} ${s.unit}`.trim();
    const sensors = (Object.keys(SENSOR) as Sensor[]).filter((k) => k !== 'phase' || o.phases > 1);
    let marked = false;
    const live = (f: (v: number) => void) => (v: number): void => {
      if (!marked) o.mark();
      marked = true;
      f(v);
      o.change();
    };
    const done = (): void => {
      marked = false;
      o.redraw();
    };
    const actKey = r.act.kind === 'heart' ? 'heart' : r.act.group;
    return h('div.rule',
      h('div.line', h('span.word', 'WHEN'),
        select('Sensor', r.sensor, sensors.map((k) => [k, SENSOR[k].name]), (k) => edit(() => {
          const n = SENSOR[k];
          r.sensor = k;
          r.cmp = n.cmp;
          [r.value, r.until] = n.start;
          if (k === 'oxygen') r.organ = o.kinds[0]!;
          else delete r.organ;
        })),
        r.sensor === 'oxygen' ? select('Organ', r.organ ?? o.kinds[0]!, o.kinds.map((k) => [k, ORGAN_NAME[k]]), (k) => edit(() => (r.organ = k))) : null,
        select('Direction', r.cmp, [['below', 'is below'], ['above', 'is above']], (c) => edit(() => {
          r.cmp = c;
          r.until = clampTo(c === 'below' ? r.value + s.step * 2 : r.value - s.step * 2, s.min, max);
        }))),
      slider('', r.value, { min: s.min, max, step: s.step, text: show, done, input: live((v) => {
        const g = Math.max(0, r.cmp === 'below' ? (r.until ?? v) - r.value : r.value - (r.until ?? v));
        r.value = round(v, s.step);
        r.until = clampTo(round(r.cmp === 'below' ? v + g : v - g, s.step), s.min, max);
      }) }),
      h('div.line', h('span.word', 'THEN'),
        select('Action', actKey, [...o.valves.map((g): [string, string] => [g, `set ${GROUP_NAME[g].toLowerCase()} valve`]), ['heart', 'shift heart rate']], (k) => edit(() => {
          r.act = k === 'heart' ? { kind: 'heart', shift: 10 } : { kind: 'valve', group: k as Group, to: r.act.kind === 'valve' ? r.act.to : 0.1 };
        }))),
      r.act.kind === 'valve'
        ? slider('', Math.round(r.act.to * 100), { min: 0, max: 100, step: 5, text: (v) => (v === 0 ? 'shut' : v === 100 ? 'open' : `to ${v}%`), done, input: live((v) => { if (r.act.kind === 'valve') r.act.to = v / 100; }) })
        : slider('', r.act.shift, { min: -15, max: 15, step: 5, text: (v) => `${v > 0 ? '+' : ''}${v} bpm`, done, input: live((v) => { if (r.act.kind === 'heart') r.act.shift = v; }) }),
      h('div.line', h('span.word', 'UNTIL'), h('span', `it is ${r.cmp === 'below' ? 'above' : 'below'}`)),
      slider('', until, { min: r.cmp === 'below' ? r.value : s.min, max: r.cmp === 'below' ? max : r.value, step: s.step, text: show, done, input: live((v) => (r.until = round(v, s.step))) }),
      gap < s.step * 0.9 ? h('p.warn', 'No gap between “when” and “until”: this reflex will flutter.') : null,
      h('div.row', button('First', () => edit(() => o.rules.unshift(...o.rules.splice(i, 1))), { icon: 'up', cls: 'soft', disabled: i === 0 }), h('span.grow'),
        button('Remove', () => edit(() => void o.rules.splice(i, 1)), { icon: 'trash', cls: 'soft' })));
  };
  return h('div.sheet', { id: 'rule-sheet' }, head('Reflexes', o.close, `${o.rules.length} of ${o.slots} used. The top one wins.`),
    ...o.rules.map(card),
    o.rules.length < o.slots ? button('Add a reflex', () => edit(() => o.rules.push(newRule(o.valves, o.kinds))), { icon: 'nerve', cls: o.rules.length ? 'soft' : 'solid', id: 'add-rule' }) : null);
}
const clampTo = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const round = (x: number, step: number): number => Math.round(Math.round(x / step) * step * 100) / 100;
